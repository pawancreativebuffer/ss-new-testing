import "server-only";

/**
 * Super School Storage Service
 *
 * Provides a unified abstraction for reading and resolving uploaded files across
 * AWS S3 (production) and local disk (fallback/development).
 *
 * S3 Storage Hierarchy (bucket `superschool-164397838027-us-east-2-an`):
 *   storage/
 *     ├── attendance/   (kid/teacher check-in/out signatures)
 *     ├── file/         (documents, messages, general attachments)
 *     ├── images/       (kid, teacher, staff avatars, events, tickets, incident pics)
 *     ├── incidents/    (incident signatures by incident ID)
 *     └── media/        (daily activity student media files)
 */

import { randomBytes } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { isS3Configured } from "./s3.client";
import { normalizeS3Key } from "./s3.resolver";
import {
  deleteFromS3,
  getPresignedDownloadUrl,
  readS3Object,
  uploadToS3,
} from "./s3.service";

const UPLOAD_ROOT = path.join(process.cwd(), "public", "uploads");
const URL_PREFIX = "/uploads";

export interface StoredFile {
  /** Relative path stored in the DB (e.g. "storage/images/1730-ab12.jpg"). */
  path: string;
  /** Public or pre-signed URL for the browser. */
  url: string;
}

const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "application/pdf": ".pdf",
};

/**
 * A file that is already on S3 — the client uploaded it straight there with a
 * presigned URL and sent back the key it was given.
 */
export interface UploadedRef {
  key: string;
}

/** Either the bytes themselves, or a file already sitting on S3. */
export type Uploadable = File | UploadedRef;

function isUploadedRef(value: Uploadable): value is UploadedRef {
  return typeof (value as UploadedRef).key === "string";
}

/**
 * Persist an uploaded `File` under `dir/` and return its relative path + public URL.
 * Uploads directly to AWS S3 (when configured) and caches locally.
 *
 * A client can also upload straight to S3 with a presigned URL and hand back
 * the key instead of the bytes — a 40 MB video has no business travelling
 * through this server twice. That key has already been checked against the
 * bucket (`takeUploadedKey`), so there is nothing left to store: the caller is
 * given the same `{ path, url }` it would have got either way, and every
 * service above stays exactly as it was.
 */
export async function saveUpload(
  file: Uploadable,
  dir = "misc",
): Promise<StoredFile> {
  if (isUploadedRef(file)) {
    const key = file.key;
    const url = isS3Configured()
      ? await getPresignedDownloadUrl(key, { expiresIn: 3600 })
      : `${URL_PREFIX}/${key}`;
    return { path: key, url };
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const ext = extFromName(file.name) ?? EXT_BY_TYPE[file.type] ?? "";
  const filename = `${Date.now()}-${randomBytes(6).toString("hex")}${ext}`;
  const relPath = path.posix.join(dir, filename);
  const s3Key = normalizeS3Key(relPath);

  if (isS3Configured() && s3Key) {
    try {
      await uploadToS3(s3Key, buffer, file.type || undefined);
      const url = await getPresignedDownloadUrl(s3Key, { expiresIn: 3600 });
      return { path: s3Key, url };
    } catch (s3Err) {
      console.error("[Storage] S3 upload failed, using disk fallback", s3Err);
    }
  }

  const absPath = path.join(UPLOAD_ROOT, dir, filename);
  await mkdir(path.dirname(absPath), { recursive: true });
  await writeFile(absPath, buffer);

  return { path: s3Key ?? relPath, url: `${URL_PREFIX}/${relPath}` };
}

/**
 * Persist a base64 data-URI under `dir/` and return its relative path + public URL.
 */
export async function saveBase64Upload(
  dataUri: string,
  dir = "misc",
): Promise<StoredFile> {
  const match = /^data:(image\/[a-z]+);base64,(.+)$/i.exec(dataUri.trim());
  if (!match?.[1] || !match[2]) {
    throw new Error("Invalid base64 image payload.");
  }
  const mime = match[1].toLowerCase();
  const buffer = Buffer.from(match[2], "base64");
  const ext = EXT_BY_TYPE[mime] ?? ".png";
  const filename = `${Date.now()}-${randomBytes(6).toString("hex")}${ext}`;
  const relPath = path.posix.join(dir, filename);
  const s3Key = normalizeS3Key(relPath);

  if (isS3Configured() && s3Key) {
    try {
      await uploadToS3(s3Key, buffer, mime);
      const url = await getPresignedDownloadUrl(s3Key, { expiresIn: 3600 });
      return { path: s3Key, url };
    } catch (s3Err) {
      console.error(
        "[Storage] S3 base64 upload failed, using disk fallback",
        s3Err,
      );
    }
  }

  const absPath = path.join(UPLOAD_ROOT, dir, filename);
  await mkdir(path.dirname(absPath), { recursive: true });
  await writeFile(absPath, buffer);
  return { path: s3Key ?? relPath, url: `${URL_PREFIX}/${relPath}` };
}

/**
 * Read a previously stored file's raw bytes (checks S3 first if configured, then local disk fallback).
 */
export async function readUpload(
  relPath: string | null | undefined,
): Promise<Uint8Array | null> {
  if (!relPath) return null;

  // 1. Try reading directly from S3 (Primary)
  if (isS3Configured()) {
    const s3Key = normalizeS3Key(relPath);
    if (s3Key) {
      const s3Bytes = await readS3Object(s3Key);
      if (s3Bytes) return s3Bytes;
    }
  }

  // 2. Fallback to local disk
  try {
    const localBytes = await readFile(path.join(UPLOAD_ROOT, relPath));
    return new Uint8Array(localBytes);
  } catch {
    // Not found locally
  }

  return null;
}

/**
 * Persist raw bytes under `dir/` with the given extension; returns the relative path + URL.
 */
export async function saveBytes(
  bytes: Uint8Array,
  dir = "misc",
  ext = ".pdf",
): Promise<StoredFile> {
  const filename = `${Date.now()}-${randomBytes(6).toString("hex")}${ext}`;
  const relPath = path.posix.join(dir, filename);
  const s3Key = normalizeS3Key(relPath);

  if (isS3Configured() && s3Key) {
    try {
      const mime = ext === ".pdf" ? "application/pdf" : undefined;
      await uploadToS3(s3Key, bytes, mime);
      const url = await getPresignedDownloadUrl(s3Key, { expiresIn: 3600 });
      return { path: s3Key, url };
    } catch (s3Err) {
      console.error(
        "[Storage] S3 saveBytes failed, using disk fallback",
        s3Err,
      );
    }
  }

  const absPath = path.join(UPLOAD_ROOT, dir, filename);
  await mkdir(path.dirname(absPath), { recursive: true });
  await writeFile(absPath, bytes);
  return { path: s3Key ?? relPath, url: `${URL_PREFIX}/${relPath}` };
}

/**
 * Remove a previously stored file (from S3 and local disk).
 */
export async function deleteUpload(
  relPath: string | null | undefined,
): Promise<void> {
  if (!relPath) return;
  if (isS3Configured()) {
    const s3Key = normalizeS3Key(relPath);
    if (s3Key) {
      await deleteFromS3(s3Key);
    }
  }
  try {
    await unlink(path.join(UPLOAD_ROOT, relPath));
  } catch {
    // File already gone or never existed
  }
}

function extFromName(name: string): string | null {
  const ext = path.extname(name);
  return ext ? ext.toLowerCase() : null;
}

// Re-export S3 client, services, and resolvers
export * from "./s3.client";
export * from "./s3.service";
export * from "./s3.resolver";
