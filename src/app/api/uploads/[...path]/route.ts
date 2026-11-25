import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";

import { isS3Configured } from "@/server/storage/s3.client";
import { normalizeS3Key } from "@/server/storage/s3.resolver";
import { getPresignedDownloadUrl } from "@/server/storage/s3.service";
import {
  LINK_LIFETIME_SECONDS,
  refusePrivateUpload,
  type UploadRefusal,
} from "@/server/storage/upload-access";

const UPLOAD_ROOT = path.join(process.cwd(), "public", "uploads");

const CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".avi": "video/x-msvideo",
};

/**
 * A refusal, as plain text.
 *
 * This route answers `<img>` tags as often as it answers a person, and a JSON
 * envelope would only be a differently shaped broken picture. `no-store`
 * because the answer is about the reader and not about the file: a 401 cached
 * against the URL would follow the next reader, who may well be signed in.
 */
function refuse({ status, message }: UploadRefusal): Response {
  return new Response(message, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path?: string[] }> | { path?: string[] } },
) {
  try {
    const rawParams = await Promise.resolve(context.params);
    const segments = Array.isArray(rawParams?.path)
      ? rawParams.path
      : typeof rawParams?.path === "string"
        ? [rawParams.path]
        : [];

    const relPath = segments.join("/");

    if (!relPath) {
      return new Response("Path is required", { status: 400 });
    }

    const s3Key = normalizeS3Key(relPath);

    /*
     * Who is asking, for the files where it matters.
     *
     * This route served the whole bucket to anyone who knew a key, and the
     * legacy keys are short enough to guess from a word list. It cannot simply
     * be closed: the phone app hands bare URLs to `<Image>`, which sends no
     * credentials at all, and the public gift-card and job pages have no reader
     * to sign in — so the gate goes only on the folders nothing anonymous ever
     * reads. `refusePrivateUpload` holds that rule, and its reasoning.
     */
    const refusal = await refusePrivateUpload(request, relPath, s3Key);
    if (refusal) return refuse(refusal);

    // 1. Direct S3 Fetch (Primary)
    if (isS3Configured()) {
      try {
        if (s3Key) {
          const presignedUrl = await getPresignedDownloadUrl(s3Key, {
            expiresIn: LINK_LIFETIME_SECONDS,
          });
          /*
           * The redirect is worth keeping for as long as the link inside it
           * actually works.
           *
           * Without any caching the browser asks us again for every thumbnail
           * on every render, and each answer is a different signed link, so
           * nothing can ever be served from the cache. It used to be kept for
           * five minutes against a link good for an hour — so a reader coming
           * back to a wall they had already loaded asked us again for every
           * picture on it, and threw away a link with fifty-five minutes left.
           *
           * Kept a minute short of the signature's own life, so a link handed
           * over at the very end of the window is still valid when it is
           * followed. `private` because that link is a key to a private file:
           * it may sit in the reader's own browser and nowhere else.
           */
          return NextResponse.redirect(new URL(presignedUrl), {
            status: 307,
            headers: {
              "Cache-Control": `private, max-age=${LINK_LIFETIME_SECONDS - 60}`,
            },
          });
        }
      } catch (s3Error) {
        console.error(
          `[UploadsRoute] S3 presign failed for path: ${relPath}`,
          s3Error,
        );
      }
    }

    // 2. Fallback to local disk (Only if S3 not configured or failed)
    const absPath = path.join(UPLOAD_ROOT, ...segments);
    if (absPath.startsWith(UPLOAD_ROOT)) {
      try {
        const file = await readFile(absPath);
        const type = CONTENT_TYPES[path.extname(absPath).toLowerCase()];
        return new Response(new Uint8Array(file), {
          headers: {
            "Content-Type": type ?? "application/octet-stream",
            "Content-Disposition": type ? "inline" : "attachment",
            "Cache-Control": "public, max-age=3600",
          },
        });
      } catch {
        // Local file missing
      }
    }

    return new Response(`File not found: ${relPath}`, { status: 404 });
  } catch (err) {
    console.error("[UploadsRoute] Unhandled error:", err);
    return new Response("Internal server error", { status: 500 });
  }
}
