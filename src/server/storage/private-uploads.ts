/**
 * Which stored files belong to one family, and which are a picture of the school.
 *
 * `GET /api/uploads/<key>` asked nothing at all of its caller, and the keys
 * written before this rewrite are guessable: 61 of the 62 rows in
 * `documents.attachment` are plain names like
 * `Super School Calendar 24_25 - Google Docs.pdf`, and 311 of the 320 pick-up
 * signatures in `attendances.in_file_name` are short names like
 * `6801ea3d554f5.png`. A parent's signature was therefore a permanent public
 * link that a word list could find.
 *
 * Closing the whole endpoint is not available to us. The phone app hands a bare
 * URL to React Native's `<Image>`, which sends neither cookie nor token, and
 * the gift-card and job pages are read by visitors with no account to sign in
 * to — so every avatar and storefront picture under `storage/images/` has to
 * stay open, or both the portal and the app go blank. What can be closed are
 * the two folders nothing anonymous ever reads: the signature folders.
 * Attendance signatures are drawn and read in the portal by signed-in staff,
 * and incident signatures reach both clients as a pre-signed S3 link the API
 * mints, so neither is fetched through this route without a session behind it.
 *
 * Left open on purpose, because the app would break: `storage/file/` and
 * `storage/file/message/` hold notes, documents and chat attachments, and the
 * app reads all three with no credentials — the chat image cache, the approval
 * preview, Microsoft's Office web viewer and `Linking.openURL` among them.
 * Gating those needs the app to send its token first.
 *
 * No `server-only` here: this is a rule about strings, with no secret and no
 * I/O, and the tests beside it cannot load a `server-only` module.
 */

/** The folders whose contents belong to one child and their school. */
const PRIVATE_FOLDERS = new Set(["attendance", "incidents"]);

/**
 * Segments that say where the bucket starts, not which folder was asked for.
 *
 * One file answers to several spellings — `/uploads/storage/attendance/x`,
 * `/storage/attendance/x`, `/api/uploads/attendance/x`, and the Laravel-era
 * `storage/app/storage/attendance/x` that the resolver still collapses. The
 * rule has to hold for every one of them, so these are skipped over rather
 * than matched against.
 */
const ROOT_SEGMENTS = new Set(["storage", "app", "public", "uploads"]);

/**
 * The path as one folder per entry, with the tricks a reader could play already
 * undone.
 *
 * `..` is resolved rather than refused: the disk fallback joins the segments
 * with `path.join`, so `images/../attendance/x.png` reads the attendance file
 * while reading, to a plain prefix test, as a picture. Case is folded for the
 * same reason — the bucket is case-sensitive but a developer's macOS disk is
 * not, and `storage/Attendance/` would otherwise serve off disk ungated.
 */
function foldersOf(requestPath: string): string[] {
  let text = requestPath;
  try {
    text = decodeURIComponent(text);
  } catch {
    // A malformed escape is no reason to stop reading the rest of the path.
  }

  const folders: string[] = [];
  for (const segment of text.toLowerCase().split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      folders.pop();
      continue;
    }
    folders.push(segment);
  }
  return folders;
}

/** The first segment that names a folder rather than the root it sits under. */
function firstFolder(requestPath: string): string | undefined {
  return foldersOf(requestPath).find((folder) => !ROOT_SEGMENTS.has(folder));
}

/** `true` when this path reaches into a folder that needs a signed-in reader. */
export function isPrivateUploadPath(
  requestPath: string | null | undefined,
): boolean {
  if (!requestPath) return false;
  const folder = firstFolder(requestPath);
  return folder !== undefined && PRIVATE_FOLDERS.has(folder);
}

/**
 * The incident a signature belongs to, when the key says which one.
 *
 * Signatures are filed as `storage/incidents/<incident id>/<file>` (see
 * `src/server/storage/index.ts`), so the report a file hangs off can be read
 * straight off the key with no lookup — which is what makes checking the reader
 * against it cheap enough to do on the way to an image. A key with no id in it
 * — an old bare name the resolver dropped into `storage/incidents/` — answers
 * null, and the caller is left with the weaker rule it already applies: signed
 * in.
 */
export function incidentIdFromUploadPath(
  requestPath: string | null | undefined,
): number | null {
  if (!requestPath) return null;

  const folders = foldersOf(requestPath);
  const at = folders.findIndex((folder) => !ROOT_SEGMENTS.has(folder));
  if (at === -1 || folders[at] !== "incidents") return null;

  const id = folders[at + 1];
  if (id === undefined || !/^\d+$/.test(id)) return null;
  /* And only when something is filed under it: `storage/incidents/37` on its
     own names the folder, not a signature inside it. */
  if (folders.length <= at + 2) return null;

  return Number(id);
}
