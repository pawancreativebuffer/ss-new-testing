import "server-only";

/**
 * Direct-to-S3 uploads: where a file may land, and how a key that came back
 * from the client is checked before it is written to a row.
 *
 * The client never sends a path. It names a category, this builds the key, and
 * when the form arrives the key is checked against the same rules plus the
 * bucket itself — a key for a file nobody uploaded is refused rather than
 * stored as a broken link.
 */
import { randomBytes } from "crypto";
import path from "path";
import { HeadObjectCommand } from "@aws-sdk/client-s3";

import { getS3BucketName, getS3Client, isS3Configured } from "./s3.client";
import { normalizeS3Key } from "./s3.resolver";

/* The rule itself lives where a browser can read it too — the same numbers have
   to be known before a file is sent, not only after it arrives. */
export {
  UPLOAD_MAX_BYTES,
  UPLOAD_MAX_BYTES_IMAGE,
  maxBytesFor,
  tooLargeMessage,
} from "@/shared/upload-limits";

/**
 * The shelves a file can go on, and the folder each one writes to.
 *
 * These are exactly the folders `saveUpload()` has always been called with, so
 * a file uploaded directly is indistinguishable from one that came through the
 * server — the same paths, read by the same resolver.
 */
const CATEGORY_DIRS = {
  teachers: "teachers",
  students: "students",
  profiles: "profiles",
  media: "media",
  notes: "notes",
  documents: "documents",
  message: "message",
  resumes: "resumes",
  events: "events",
  /** An incident's photo. Its signatures are filed per incident — see `scope`. */
  incident: "images/incident",
  /** Signatures on an incident: `incidents/<id>`. */
  incidents: "incidents",
  /** Signatures on a day's attendance: `attendance/<date>`. */
  attendance: "attendance",
  misc: "misc",
} as const;

export const UPLOAD_CATEGORIES = Object.keys(CATEGORY_DIRS) as [
  UploadCategory,
  ...UploadCategory[],
];

export type UploadCategory = keyof typeof CATEGORY_DIRS;

/** Categories that file per record, and so need a `scope` to be complete. */
const SCOPED: ReadonlySet<UploadCategory> = new Set([
  "incidents",
  "attendance",
]);

/** What a phone or a browser may send. Anything else is refused outright. */
const ALLOWED_TYPES = [
  /^image\/(jpeg|jpg|png|webp|gif|heic|heif)$/i,
  /^video\/(mp4|quicktime|x-m4v|webm|3gpp)$/i,
  /^audio\/(mpeg|mp4|aac|wav|webm)$/i,
  /^application\/pdf$/i,
  /^application\/msword$/i,
  /^application\/vnd\.openxmlformats-officedocument\..+$/i,
  /^application\/vnd\.ms-(excel|powerpoint)$/i,
  /^text\/(plain|csv)$/i,
];

export function isAllowedUploadType(contentType: string): boolean {
  return ALLOWED_TYPES.some((pattern) => pattern.test(contentType.trim()));
}

const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/heic": ".heic",
  "video/mp4": ".mp4",
  "video/quicktime": ".mov",
  "video/webm": ".webm",
  "application/pdf": ".pdf",
};

/** The extension from the name, or from the type, or nothing. Never a path. */
function extensionFor(filename: string, contentType: string): string {
  const fromName = path.extname(filename).toLowerCase();
  if (/^\.[a-z0-9]{1,5}$/.test(fromName)) return fromName;
  return EXT_BY_TYPE[contentType.toLowerCase()] ?? "";
}

export interface BuildKeyInput {
  category: UploadCategory;
  scope?: string;
  filename: string;
  contentType: string;
}

/**
 * The key a file will be written to — built here, never sent by the client.
 *
 * Same shape as `saveUpload()`: `storage/<dir>/<millis>-<random><ext>`. The
 * random half is what stops one upload landing on another when two people press
 * save in the same millisecond.
 */
export function buildUploadKey(input: BuildKeyInput): string | null {
  const dir = CATEGORY_DIRS[input.category];
  if (!dir) return null;

  const scope = input.scope?.trim();
  if (SCOPED.has(input.category) && !scope) return null;

  const folder = scope ? `${dir}/${scope}` : dir;
  const ext = extensionFor(input.filename, input.contentType);
  const name = `${Date.now()}-${randomBytes(6).toString("hex")}${ext}`;
  return normalizeS3Key(path.posix.join(folder, name));
}

/**
 * A key that came back from a client, checked before anything is stored.
 *
 * Two things are asked. Is it one of ours — under `storage/`, no traversal, no
 * host? And is there actually an object there? Without the second question a
 * request could name any key it liked, or a key for an upload that failed
 * halfway, and the row would point at nothing for ever.
 *
 * Returns the canonical key, or null — the caller then falls back to whatever
 * it did before (a multipart file, or no file at all).
 */
export async function takeUploadedKey(value: unknown): Promise<string | null> {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw || raw.includes("..") || /^[a-z]+:\/\//i.test(raw)) return null;

  const key = normalizeS3Key(raw);
  if (!key || !key.startsWith("storage/")) return null;
  if (!isS3Configured()) return null;

  try {
    await getS3Client().send(
      new HeadObjectCommand({ Bucket: getS3BucketName(), Key: key }),
    );
    return key;
  } catch {
    return null;
  }
}
