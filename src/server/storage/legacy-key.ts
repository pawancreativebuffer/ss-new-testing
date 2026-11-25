import "server-only";

/**
 * Where a legacy attachment actually sits.
 *
 * Old rows kept a bare filename — `test.pdf` — and the folder was decided by
 * whichever controller wrote it. A note's attachment therefore might be under
 * `storage/file/`, or `storage/file/documents/` if it came from the documents
 * screen, or `storage/files/`. The resolver has to pick one, so it picks the
 * first; for every row written elsewhere that key is a 404, and S3 answers a
 * 404 with an XML error document. The phone and the browser then show exactly
 * that — a page of markup where a PDF should be.
 *
 * Rows written by `saveUpload` carry the whole key and never come through here,
 * and the candidate is asked for first, so the ordinary case costs one question
 * and the other folders are only tried for a file that is genuinely not where
 * it was expected.
 *
 * A file that is found nowhere keeps the candidate it came in with. The check
 * is a lookup over the network and can fail for reasons that have nothing to do
 * with the key; dropping an attachment the school can see today because one
 * HeadObject went wrong would be the worse bug of the two.
 */
import { checkS3ObjectExists } from "./s3.service";

/** Keys already resolved, so the same attachment is not looked up twice. */
const found = new Map<string, string>();

/** The folders a bare filename has been written into, in the order to try. */
const FOLDERS = [
  "storage/file/documents",
  "storage/files",
  "storage/file/message",
  "storage",
] as const;

/**
 * Attachments are looked for; pictures are not.
 *
 * A picture that is not where it should be simply does not draw and the reader
 * sees initials. A document that is not where it should be is handed to them as
 * a page of S3's error XML, which is what this is here to stop. Pictures are
 * much the commoner reference, so leaving them out keeps this off the path of
 * nearly every screen.
 */
const SEARCHED = new Set(["notes", "documents", "messages", "files"]);

export function searchesForFile(category: string | undefined): boolean {
  return category !== undefined && SEARCHED.has(category);
}

/** Whether the object is there, treating any failure to ask as "do not know". */
async function exists(key: string): Promise<boolean> {
  try {
    return await checkS3ObjectExists(key);
  } catch {
    return false;
  }
}

/**
 * The key an attachment is really under, or the one it was asked for.
 *
 * `candidate` is what the resolver worked out from the stored name.
 */
export async function resolveLegacyFileKey(
  candidate: string,
  fileName: string,
): Promise<string> {
  const name = fileName.trim();
  /* A stored path, not a bare name: it is already the whole answer. */
  if (!name || name.includes("/")) return candidate;

  const remembered = found.get(name);
  if (remembered) return remembered;

  if (await exists(candidate)) {
    found.set(name, candidate);
    return candidate;
  }

  /* Only now, and one at a time: this is the unusual path, and asking S3 four
     things at once to answer a question it has already answered "no" to is a
     burst of requests for nothing. */
  for (const folder of FOLDERS) {
    const key = `${folder}/${name}`;
    if (key === candidate) continue;
    if (await exists(key)) {
      found.set(name, key);
      return key;
    }
  }

  return candidate;
}
