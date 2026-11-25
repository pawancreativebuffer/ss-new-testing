import "server-only";

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  type GetObjectCommandInput,
  type PutObjectCommandInput,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import { env } from "@/config/env";

import { getS3BucketName, getS3Client } from "./s3.client";

export interface PresignedDownloadOptions {
  /** Lifetime of the presigned URL in seconds (default: 3600 = 1 hr). */
  expiresIn?: number;
  /** Optional custom download filename (sets Content-Disposition: attachment; filename="..."). */
  downloadFilename?: string;
  /** Override ResponseContentType header if needed. */
  contentType?: string;
}

export interface PresignedUploadOptions {
  /** Lifetime of the upload URL in seconds (default: 900 = 15 min). */
  expiresIn?: number;
  /** Expected MIME type (e.g. "image/jpeg", "application/pdf"). */
  contentType?: string;
  /** Content length constraint in bytes if known. */
  contentLength?: number;
  /** Metadata key-value pairs attached to the S3 object. */
  metadata?: Record<string, string>;
}

/**
 * How often a fresh read link is minted: ten minutes.
 *
 * Long enough that a picture opened straight after it was seen is the same URL
 * and comes from the cache; short enough that a link somebody copies out of the
 * page is not worth much for long.
 */
const SIGNING_WINDOW_SECONDS = 600;

/**
 * Generates a pre-signed GET URL for reading/downloading a private file from S3.
 *
 * @param key - The S3 object key (e.g. "storage/images/photo.jpg")
 * @param options - Options including expiry duration and download disposition
 */
export async function getPresignedDownloadUrl(
  key: string,
  options?: PresignedDownloadOptions,
): Promise<string> {
  const client = getS3Client();
  const bucket = getS3BucketName();
  const expiresIn =
    options?.expiresIn ?? env.AWS_S3_PRESIGNED_EXPIRY_SECONDS ?? 3600;

  const params: GetObjectCommandInput = {
    Bucket: bucket,
    Key: key,
  };

  if (options?.downloadFilename) {
    params.ResponseContentDisposition = `attachment; filename="${encodeURIComponent(options.downloadFilename)}"`;
  }

  if (options?.contentType) {
    params.ResponseContentType = options.contentType;
  }

  /*
   * And S3 is asked to say the file may be kept for an hour.
   *
   * A stored object carries no cache header of its own, so a phone and a
   * browser had nothing to go on and fetched the picture again every time it
   * was shown. `private` keeps it in the reader's own cache and out of any
   * shared one — these are children's photographs.
   */
  params.ResponseCacheControl = "private, max-age=3600";

  const command = new GetObjectCommand(params);
  /*
   * The same link for the same file, for a while.
   *
   * A presigned URL is signed with the current second, so asking for the same
   * photograph twice gave two different URLs — and a browser or a phone caches
   * a picture by its URL. Every thumbnail already on screen was downloaded
   * again the moment it was opened, which is why a picture that was plainly
   * *there* took a second to appear.
   *
   * Signing from the top of a window instead makes the link identical for
   * everyone asking within it, so the copy already downloaded is the copy shown.
   * The link still expires on its own schedule; the window only decides how
   * often a new one is minted.
   */
  const window = Math.min(SIGNING_WINDOW_SECONDS, Math.max(1, expiresIn));
  const signingDate = new Date(
    Math.floor(Date.now() / (window * 1000)) * window * 1000,
  );
  return await getSignedUrl(client, command, {
    // The window has already gone by when the link is signed from its start, so
    // the life of the link has to cover it as well as the time it is used for.
    expiresIn: expiresIn + window,
    signingDate,
  });
}

/**
 * Generates a pre-signed PUT URL for direct client-to-S3 uploads.
 *
 * @param key - Destination S3 object key
 * @param options - Upload options including content-type and expiry
 */
export async function getPresignedUploadUrl(
  key: string,
  options?: PresignedUploadOptions,
): Promise<string> {
  const client = getS3Client();
  const bucket = getS3BucketName();
  const expiresIn = options?.expiresIn ?? 900; // 15 minutes default

  const params: PutObjectCommandInput = {
    Bucket: bucket,
    Key: key,
  };

  if (options?.contentType) {
    params.ContentType = options.contentType;
  }

  if (options?.metadata) {
    params.Metadata = options.metadata;
  }

  const command = new PutObjectCommand(params);
  return await getSignedUrl(client, command, { expiresIn });
}

/**
 * Check whether an object exists in S3 (via HeadObject).
 */
export async function checkS3ObjectExists(key: string): Promise<boolean> {
  try {
    const client = getS3Client();
    const bucket = getS3BucketName();
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return true;
  } catch (error: unknown) {
    const err = error as {
      name?: string;
      $metadata?: { httpStatusCode?: number };
    };
    if (err?.name === "NotFound" || err?.$metadata?.httpStatusCode === 404) {
      return false;
    }
    throw error;
  }
}

/**
 * Reads the raw bytes of an S3 object into memory. Returns null if missing or error.
 */
export async function readS3Object(key: string): Promise<Uint8Array | null> {
  try {
    const client = getS3Client();
    const bucket = getS3BucketName();
    const response = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
      }),
    );

    if (!response.Body) {
      return null;
    }

    const byteArray = await response.Body.transformToByteArray();
    return byteArray;
  } catch {
    return null;
  }
}

/**
 * Returns a static public URL for the S3 object (if bucket is public or behind CloudFront).
 */
export function getS3PublicUrl(key: string): string {
  if (env.AWS_S3_CUSTOM_DOMAIN) {
    const base = env.AWS_S3_CUSTOM_DOMAIN.replace(/\/+$/, "");
    return `${base}/${key.replace(/^\/+/, "")}`;
  }
  const bucket = getS3BucketName();
  const region = env.AWS_REGION || "us-east-2";
  return `https://${bucket}.s3.${region}.amazonaws.com/${key.replace(/^\/+/, "")}`;
}

/**
 * Direct server-side upload of a buffer/bytes to AWS S3.
 */
export async function uploadToS3(
  key: string,
  body: Buffer | Uint8Array,
  contentType?: string,
): Promise<void> {
  const client = getS3Client();
  const bucket = getS3BucketName();
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  );
}

/**
 * Direct server-side deletion of an object in AWS S3.
 */
export async function deleteFromS3(key: string): Promise<void> {
  try {
    const client = getS3Client();
    const bucket = getS3BucketName();
    await client.send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: key,
      }),
    );
  } catch (err) {
    console.error(`[S3] Failed to delete object: ${key}`, err);
  }
}
