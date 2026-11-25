/**
 * Uploading a file straight to S3 from the browser.
 *
 * The page asks the server for a one-time URL, PUTs the file to the bucket, and
 * then submits the form with the key it was given. Nothing about the file
 * passes through the app server: a 40 MB video used to be read into its memory
 * and written out again, and every upload was as slow as our own hosting.
 *
 * Where the file lands is the server's decision — this side names a category,
 * never a path.
 */

import { maxBytesFor, tooLargeMessage } from "@/shared/upload-limits";

/** The shelves the server will file an upload under. */
export type UploadCategory =
  | "teachers"
  | "students"
  | "profiles"
  | "media"
  | "notes"
  | "documents"
  | "message"
  | "resumes"
  | "events"
  | "incident"
  | "incidents"
  | "attendance"
  | "misc";

export interface UploadOptions {
  category: UploadCategory;
  /** The record it hangs off, for the shelves filed per record. */
  scope?: string | number;
  /**
   * How far the file has got, 0–1, as it goes.
   *
   * Reported so the thing being uploaded can show its own progress — a picture
   * in a chat is drawn straight away and fills in as it lands. `fetch` cannot
   * report an upload's progress at all, which is why the PUT below is made with
   * `XMLHttpRequest`; the fallback through our own server has no progress to
   * give and simply says nothing.
   */
  onProgress?: (fraction: number) => void;
}

/**
 * One PUT, with something to say for itself.
 *
 * Resolves with the status code so the caller decides what counts as success,
 * and rejects only when the request could not be made at all — a refusal from
 * S3 is an answer, not a failure to ask.
 */
function putWithProgress(
  url: string,
  file: File,
  contentType: string,
  onProgress?: (fraction: number) => void,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", contentType);
    if (onProgress) {
      request.upload.addEventListener("progress", (event) => {
        if (!event.lengthComputable || event.total === 0) return;
        // Never quite 1 until the response is in: the last chunk and the
        // answer can arrive together, leaving a bar stuck just short.
        onProgress(Math.min(event.loaded / event.total, 0.99));
      });
    }
    request.addEventListener("load", () => {
      onProgress?.(1);
      resolve(request.status);
    });
    request.addEventListener("error", () => reject(new Error("upload failed")));
    request.addEventListener("abort", () =>
      reject(new Error("upload aborted")),
    );
    request.send(file);
  });
}

interface Ticket {
  key: string;
  url: string;
  content_type: string;
}

/**
 * Sends one file to S3 and returns the key to submit with the form.
 *
 * Throws with the server's own words when the file is refused (wrong type, too
 * large) so the form can show them.
 */
export async function uploadToS3(
  file: File,
  options: UploadOptions,
): Promise<string> {
  /*
   * Refused here rather than after it has been sent.
   *
   * The server has the same rule and is still the one that decides — but it
   * only gets to say so once the bytes have travelled, which on a large file is
   * a long wait ending in a refusal. The phone app has always checked before
   * picking; this is the same rule, said at the same moment.
   */
  if (file.size > maxBytesFor(file.type)) {
    throw new Error(tooLargeMessage(file.type));
  }

  // 1. Attempt direct-to-S3 presigned upload
  try {
    const response = await fetch("/api/storage/upload-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category: options.category,
        ...(options.scope !== undefined
          ? { scope: String(options.scope) }
          : {}),
        filename: file.name,
        content_type: file.type || "application/octet-stream",
        size: file.size,
      }),
    });

    if (response.ok) {
      const body = (await response.json().catch(() => null)) as {
        data?: Ticket;
        message?: string;
      } | null;

      if (body?.data?.url) {
        const status = await putWithProgress(
          body.data.url,
          file,
          body.data.content_type,
          options.onProgress,
        );

        if (status >= 200 && status < 300) {
          return body.data.key;
        }
      }
    }
  } catch (err) {
    console.warn(
      "[uploadToS3] Direct S3 upload failed (CORS/network), falling back to server upload:",
      err,
    );
  }

  // 2. Resilient Fallback: Upload via server-side endpoint (immune to browser CORS)
  const fd = new FormData();
  fd.append("file", file);
  fd.append("category", options.category);
  if (options.scope !== undefined) {
    fd.append("scope", String(options.scope));
  }

  const serverRes = await fetch("/api/storage/upload", {
    method: "POST",
    body: fd,
  });

  const serverBody = (await serverRes.json().catch(() => null)) as {
    data?: { key: string };
    message?: string;
  } | null;

  if (!serverRes.ok || !serverBody?.data?.key) {
    throw new Error(
      serverBody?.message ??
        "That file could not be uploaded. Please try again.",
    );
  }

  return serverBody.data.key;
}

/**
 * What to tell somebody when a file never reached the bucket.
 *
 * `uploadToS3` throws with the reason in its own words — too large, the wrong
 * kind of file, the server's own refusal — so a form only has to ask for it.
 * Every form that uploads needs this sentence, and a form that catches nothing
 * leaves a spinner turning over a failure nobody described.
 */
export function uploadFailure(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "That file could not be uploaded. Please try again.";
}

/** The same for a signature pad's `data:image/png;base64,…`. */
export async function uploadDataUriToS3(
  dataUri: string,
  options: UploadOptions & { filename?: string },
): Promise<string> {
  const blob = await (await fetch(dataUri)).blob();
  const file = new File([blob], options.filename ?? "signature.png", {
    type: blob.type || "image/png",
  });
  return uploadToS3(file, options);
}
