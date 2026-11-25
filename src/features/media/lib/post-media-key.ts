/**
 * Where one post's file actually lives.
 *
 * Three shapes have been written into these two columns over the years, and a
 * reader opening a photograph from 2024 must not be able to tell which. Kept
 * apart from the service so the rule can be read — and tested — on its own.
 */

/** The stored file's key, whichever of the three shapes the row holds. */
export function postMediaKey(
  mediaUrl: string | null | undefined,
  mediaName: string | null | undefined,
): string | null {
  const url = mediaUrl?.trim() || null;
  const name = mediaName?.trim() || null;
  if (!url && !name) return null;

  /*
   * An absolute link. Two very different kinds live here.
   *
   * One is a link into *our* bucket, written by an upload that stored the
   * signed URL instead of the key — the signature is dead weight and the path
   * is the key. The other is the old Laravel host's own address, written while
   * the file still lived there. Those files were moved into the bucket under
   * the very same `storage/...` path, and the old host now answers 404 for
   * every one of them — passing such a link through hands the reader a page of
   * HTML where a video should be, which the player can only report as a file it
   * cannot play.
   *
   * So the host is ignored in both cases and the key is what the path says it
   * is, from its `storage/` segment onwards. A link with no such segment is
   * genuinely somebody else's and is still passed through untouched.
   */
  if (url?.startsWith("http")) {
    try {
      const path = decodeURIComponent(new URL(url).pathname).replace(
        /^\/+/,
        "",
      );
      const at = path.indexOf("storage/");
      if (at >= 0) return path.slice(at);
      return /amazonaws\.com/i.test(url) ? path : null;
    } catch {
      return name;
    }
  }

  if (url && name) {
    if (url.endsWith(name) || url.includes(name)) return url;
    return `${url.replace(/\/+$/, "")}/${name}`;
  }
  return url ?? name;
}
