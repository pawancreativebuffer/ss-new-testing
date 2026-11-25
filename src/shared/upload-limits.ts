/**
 * What an upload may weigh, and what to say when it does not.
 *
 * One rule for the whole product: the browser checks it before sending, the
 * phone app checks it before picking, and the server checks it again because
 * neither of those is trustworthy. They were three different answers before —
 * the app refused at 20 MB, the server at 200, and the browser not at all, so
 * the same photograph was fine in one place and refused in another.
 *
 * Kept apart from `@/server/storage/uploads` on purpose: that module reaches
 * for S3 and the filesystem, which a browser bundle must not pull in.
 */

/** 200 MB — well past any school video, far short of anything abusive. */
export const UPLOAD_MAX_BYTES = 200 * 1024 * 1024;

/**
 * 20 MB for a picture.
 *
 * A photograph that large is already past what any phone camera produces, and
 * the difference between a 20 MB and a 200 MB image is not something anyone
 * sees — it is a scan or an export that was never meant to be sent. Video is
 * the only thing here that honestly needs the larger ceiling.
 */
export const UPLOAD_MAX_BYTES_IMAGE = 20 * 1024 * 1024;

function isImage(contentType: string): boolean {
  return /^image\//i.test(contentType.trim());
}

/** What this kind of file may weigh. */
export function maxBytesFor(contentType: string): number {
  return isImage(contentType) ? UPLOAD_MAX_BYTES_IMAGE : UPLOAD_MAX_BYTES;
}

/**
 * Why it was refused, in the words the person needs.
 *
 * "That file is too large" leaves them to guess what would not be, and to try
 * again with something else that is also too large.
 */
export function tooLargeMessage(contentType: string): string {
  const mb = Math.round(maxBytesFor(contentType) / (1024 * 1024));
  return `${isImage(contentType) ? "Images" : "Files"} must be under ${mb} MB.`;
}

/**
 * What a file picker should offer, matching what the server accepts.
 *
 * Without it the browser offers everything and the refusal comes from the
 * server, after the file has been chosen — the phone app has always narrowed
 * the picker instead.
 */
export const UPLOAD_ACCEPT = [
  "image/*",
  "video/*",
  "audio/*",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.ms-excel",
  "application/vnd.ms-powerpoint",
  "text/plain",
  "text/csv",
].join(",");
