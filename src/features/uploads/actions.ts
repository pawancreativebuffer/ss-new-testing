"use server";

/**
 * Saving a file the school has stored.
 *
 * Files live in S3 and are read through signed links. A browser will not let a
 * page read the bytes of another origin unless that origin says so, and the
 * `download` attribute on a cross-origin link is ignored — so both ways of
 * saving a file from here failed quietly: the fetch was refused, or the photo
 * simply opened in a new tab and had to be saved by hand.
 *
 * S3 will label the file itself. The same signed link, asked to answer with
 * `Content-Disposition: attachment`, downloads. The browser goes straight to
 * the bucket, so a long video never has to travel through the page first.
 */
import { getCurrentUser } from "@/server/auth/session";
import {
  normalizeS3Key,
  type MediaCategory,
} from "@/server/storage/s3.resolver";
import { getPresignedDownloadUrl } from "@/server/storage/s3.service";
import { refusePrivateUploadTo } from "@/server/storage/upload-access";

export type DownloadUrlResult =
  | { ok: true; url: string }
  | { ok: false; error: string };

export async function fileDownloadUrlAction(
  url: string,
  name?: string | null,
  category: MediaCategory = "media",
): Promise<DownloadUrlResult> {
  const user = await getCurrentUser();
  if (!user)
    return {
      ok: false,
      error: "Your session has expired. Please sign in again.",
    };

  /* Only the path is taken from the page: a whole URL is not something to sign
     blind, and the key is all the bucket needs. */
  let pathname = url;
  try {
    if (/^https?:\/\//i.test(url)) pathname = new URL(url).pathname;
  } catch {
    return {
      ok: false,
      error: "That file could not be saved. Please try again.",
    };
  }

  const key = normalizeS3Key(decodeURIComponent(pathname), category);
  if (!key)
    return {
      ok: false,
      error: "That file could not be saved. Please try again.",
    };

  /* The same rule the `/api/uploads` route applies: a file in a private folder
     needs a reader entitled to it, and an incident's signature needs one who
     may read that report. This action signs whatever key the page hands it, so
     without this it was another way to the same files. */
  const refusal = await refusePrivateUploadTo(user, pathname, key);
  if (refusal) return { ok: false, error: refusal.message };

  const filename = (name ?? key).split("/").pop() || "download";
  return {
    ok: true,
    url: await getPresignedDownloadUrl(key, {
      expiresIn: 300,
      downloadFilename: filename,
    }),
  };
}
