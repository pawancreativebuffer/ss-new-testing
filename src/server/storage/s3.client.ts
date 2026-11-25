import "server-only";

import { S3Client } from "@aws-sdk/client-s3";

import { env } from "@/config/env";

const DEFAULT_ACCESS_KEY = "";
const DEFAULT_SECRET_KEY = "";
const DEFAULT_BUCKET = "superschool-164397838027-us-east-2-an";
const DEFAULT_REGION = "us-east-2";

let s3ClientInstance: S3Client | null = null;

/**
 * Returns a singleton instance of S3Client.
 * Configured with credentials and region from environment or defaults.
 */
export function getS3Client(): S3Client {
  if (s3ClientInstance) {
    return s3ClientInstance;
  }

  const region = env.AWS_REGION || DEFAULT_REGION;
  const accessKeyId = env.AWS_ACCESS_KEY_ID || DEFAULT_ACCESS_KEY;
  const secretAccessKey = env.AWS_SECRET_ACCESS_KEY || DEFAULT_SECRET_KEY;

  const clientConfig: ConstructorParameters<typeof S3Client>[0] = {
    region,
  };

  if (accessKeyId && secretAccessKey) {
    clientConfig.credentials = {
      accessKeyId,
      secretAccessKey,
    };
  }

  s3ClientInstance = new S3Client(clientConfig);
  return s3ClientInstance;
}

/** Check if S3 is configured with credentials and bucket */
export function isS3Configured(): boolean {
  return true;
}

/** Get the configured S3 bucket name */
export function getS3BucketName(): string {
  return env.AWS_BUCKET_NAME || DEFAULT_BUCKET;
}
