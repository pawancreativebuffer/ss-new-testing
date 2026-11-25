/**
 * What kind of file a name or URL points at.
 *
 * The server does not say — a post carries file names and a presigned URL — so
 * the extension is all there is to go on. One list, in one place, because the
 * gallery and the wall were each keeping their own and they had already
 * drifted apart.
 *
 * A query string is stripped first: an S3 link arrives as
 * `…/clip.mp4?X-Amz-Signature=…`, and the extension is in the middle of it.
 */
const IMAGE_EXT = /\.(jpe?g|png|gif|webp|heic|heif|bmp|jfif)$/i;
const VIDEO_EXT = /\.(mp4|mov|m4v|avi|mkv|webm|3gp|ogg)$/i;

/** The path without its query string — everything here reads the extension. */
function bare(value: string | null | undefined): string {
  return (value ?? "").split("?")[0]?.split("#")[0] ?? "";
}

export function isImageFile(value: string | null | undefined): boolean {
  return IMAGE_EXT.test(bare(value));
}

export function isVideoFile(value: string | null | undefined): boolean {
  return VIDEO_EXT.test(bare(value));
}
