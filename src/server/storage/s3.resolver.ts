import "server-only";

import { resolveLegacyFileKey, searchesForFile } from "./legacy-key";
import { isS3Configured } from "./s3.client";
import {
  getPresignedDownloadUrl,
  getS3PublicUrl,
  type PresignedDownloadOptions,
} from "./s3.service";

export type MediaCategory =
  | "images"
  | "attendance"
  | "incidents"
  | "documents"
  | "messages"
  | "media"
  | "notes"
  | "files"
  | "misc";

export interface ResolveUrlOptions extends PresignedDownloadOptions {
  /**
   * If true, generates a time-limited AWS S3 Pre-signed URL.
   * If false, returns a static S3 / CloudFront public URL.
   * Default: true (when S3 is configured).
   */
  signed?: boolean;
  /**
   * Hint category to construct S3 key if raw filename without folder prefix is given.
   */
  category?: MediaCategory;
}

/**
 * Normalizes any database path or legacy URL into a canonical S3 Object Key.
 *
 * Examples:
 * - "http://localhost/storage/app/storage/images/photo.jpg" -> "storage/images/photo.jpg"
 * - "/storage/app/storage/images/photo.jpg"               -> "storage/images/photo.jpg"
 * - "storage/images/photo.jpg"                            -> "storage/images/photo.jpg"
 * - "storage/app/storage/attendance/2025/kid/sign.png"    -> "storage/attendance/2025/kid/sign.png"
 * - "storage/incidents/15/sign.png"                       -> "storage/incidents/15/sign.png"
 * - "storage/file/documents/test.pdf"                     -> "storage/file/documents/test.pdf"
 * - "photo.jpg" (with category "images")                  -> "storage/images/photo.jpg"
 */
export function normalizeS3Key(
  input: string | null | undefined,
  category: MediaCategory = "images",
): string | null {
  if (!input) return null;

  let cleaned = input.trim();
  if (!cleaned) return null;

  // If it's a data URI or external third-party URL (e.g. Google avatar, placeholder)
  if (cleaned.startsWith("data:") || cleaned.startsWith("blob:")) {
    return null; // Return null so caller preserves data URIs directly
  }

  // Remove full domain if present
  try {
    if (cleaned.startsWith("http://") || cleaned.startsWith("https://")) {
      const url = new URL(cleaned);
      cleaned = url.pathname;
    }
  } catch {
    // Not a valid URL, treat as path string
  }

  // Decode URI encoding if present (e.g. `%20` -> ` `)
  try {
    cleaned = decodeURIComponent(cleaned);
  } catch {
    // Keep original if malformed
  }

  // Remove leading slashes
  cleaned = cleaned.replace(/^\/+/, "");

  // Clean redundant Laravel app/storage prefixes
  while (
    cleaned.startsWith("storage/app/storage/") ||
    cleaned.startsWith("storage/app/") ||
    cleaned.startsWith("app/storage/") ||
    cleaned.startsWith("storage/storage/")
  ) {
    cleaned = cleaned
      .replace(/^storage\/app\/storage\//, "storage/")
      .replace(/^storage\/app\//, "")
      .replace(/^app\/storage\//, "storage/")
      .replace(/^storage\/storage\//, "storage/");
  }

  // Strip `public/uploads/` or `uploads/`
  if (cleaned.startsWith("public/uploads/")) {
    cleaned = cleaned.replace(/^public\/uploads\//, "storage/");
  } else if (cleaned.startsWith("uploads/")) {
    cleaned = cleaned.replace(/^uploads\//, "storage/");
  }

  // Ensure standard `storage/` root prefix if already structured
  if (cleaned.startsWith("storage/")) {
    // If it's `storage/something`, ensure there's no double `storage/` inside
    return cleaned.replace(/^storage\/(app\/)?(storage\/)+/, "storage/");
  }

  // Handle known top-level subfolders that were uploaded inside `storage/`
  if (
    cleaned.startsWith("attendance/") ||
    cleaned.startsWith("images/") ||
    cleaned.startsWith("incidents/") ||
    cleaned.startsWith("file/") ||
    cleaned.startsWith("files/") ||
    cleaned.startsWith("media/")
  ) {
    return `storage/${cleaned}`;
  }

  // Handle notes folder prefix
  if (cleaned.startsWith("notes/")) {
    return `storage/file/${cleaned.replace(/^notes\//, "")}`;
  }

  // Handle message attachments prefix
  if (cleaned.startsWith("message/") || cleaned.startsWith("messages/")) {
    return `storage/file/message/${cleaned.replace(/^messages?\//, "")}`;
  }

  // Handle documents prefix
  if (cleaned.startsWith("documents/")) {
    return `storage/file/documents/${cleaned.replace(/^documents\//, "")}`;
  }

  // Auto-detect document vs image extensions for raw filenames
  const lower = cleaned.toLowerCase();
  const isDocument =
    lower.endsWith(".pdf") ||
    lower.endsWith(".doc") ||
    lower.endsWith(".docx") ||
    lower.endsWith(".csv") ||
    lower.endsWith(".xlsx") ||
    lower.endsWith(".txt");

  if (category === "images" && isDocument) {
    category = "notes";
  }

  // If it's just a raw filename (e.g. "avatar.png"), use the category hint
  switch (category) {
    case "attendance":
      return `storage/attendance/${cleaned}`;
    case "incidents":
      return `storage/incidents/${cleaned}`;
    case "documents":
      return `storage/file/documents/${cleaned}`;
    case "messages":
      return `storage/file/message/${cleaned}`;
    case "media":
      return `storage/media/file/${cleaned}`;
    case "notes":
      return `storage/file/${cleaned}`;
    case "files":
      return `storage/files/${cleaned}`;
    case "images":
    default:
      return `storage/images/${cleaned}`;
  }
}

/**
 * High-level helper: Resolves a database file reference to an S3 URL (Signed or Public).
 * If input is null/empty or already a data-URI, handles it safely.
 *
 * @param dbPath - Path stored in MySQL (e.g. kid image, incident sign, document attachment)
 * @param options - Signed URL expiry, category hint, download disposition
 * @returns Resolves to pre-signed S3 URL or public URL, or null if empty
 */
/**
 * A stored folder and a stored filename, joined into one key.
 *
 * Two shapes live in these columns. The legacy app wrote a bare filename into
 * `*_sign_file` and kept the folder beside it in `sign_url`; `saveUpload` now
 * writes the whole key into the same column. Joining the two blindly turns the
 * second shape into `incidents/37/storage/incidents/37/x.png`, which is a key
 * nothing is stored under — a signature uploaded a minute ago comes back 404.
 *
 * So the folder is only prepended to a name that is really just a name.
 */
export function joinStoredPath(
  folder: string | null | undefined,
  file: string | null | undefined,
  fallbackFolder: string,
): string | null {
  const name = file?.trim();
  if (!name) return null;
  // Already a path — from `saveUpload`, or an absolute URL from somewhere else.
  if (name.includes("/")) return name;
  const dir = folder?.trim().replace(/\/+$/, "");
  return dir ? `${dir}/${name}` : `${fallbackFolder}/${name}`;
}

export async function resolveMediaUrl(
  dbPath: string | null | undefined,
  options: ResolveUrlOptions = {},
): Promise<string | null> {
  if (!dbPath || !dbPath.trim()) return null;

  const raw = dbPath.trim();

  // If already data URI or absolute external link (non-local), return as is
  if (
    raw.startsWith("data:") ||
    raw.startsWith("blob:") ||
    (raw.startsWith("http") &&
      !raw.includes("localhost") &&
      !raw.includes("superschool"))
  ) {
    return raw;
  }

  const candidate = normalizeS3Key(raw, options.category);
  if (!candidate) return raw;

  /*
   * A bare filename is a guess, so it is checked before it is signed.
   *
   * Old rows kept only the name and the folder was whichever screen wrote it;
   * signing the wrong folder hands the reader a 404, which S3 answers with an
   * XML error document — a page of XML where a PDF should be. A row that
   * carries its whole key skips this entirely.
   */
  const s3Key =
    isS3Configured() && searchesForFile(options.category)
      ? await resolveLegacyFileKey(candidate, raw)
      : candidate;

  // If S3 is configured, generate Signed or Public URL
  if (isS3Configured()) {
    const useSigned = options.signed !== false;
    if (useSigned) {
      try {
        return await getPresignedDownloadUrl(s3Key, options);
      } catch (err) {
        console.error(
          `[S3Resolver] Failed to generate presigned URL for key: ${s3Key}`,
          err,
        );
        return getS3PublicUrl(s3Key);
      }
    }
    return getS3PublicUrl(s3Key);
  }

  // Fallback to local uploads URL
  return `/${s3Key}`;
}

/**
 * Synchronous resolver for server/client where async isn't available:
 * Returns the public S3 URL or local path.
 */
export function resolveMediaPublicUrl(
  dbPath: string | null | undefined,
  category: MediaCategory = "images",
): string | null {
  if (!dbPath || !dbPath.trim()) return null;
  const raw = dbPath.trim();

  if (
    raw.startsWith("data:") ||
    raw.startsWith("blob:") ||
    raw.startsWith("http")
  ) {
    return raw;
  }

  const s3Key = normalizeS3Key(raw, category);
  if (!s3Key) return raw;

  return getS3PublicUrl(s3Key);
}
