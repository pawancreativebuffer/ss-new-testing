/**
 * Where the next page of the student list starts — the last row of the page
 * before it, rather than a count of rows.
 *
 * The roster was paged by offset: page 3 meant "skip forty". A student added
 * while somebody was scrolling pushed every name down one, so the next page
 * began with a child already shown; one removed pulled them all up, and a
 * child was skipped and never shown at all. Neither is the reader's doing, and
 * the second one is invisible. Asked from the last row instead — "after this
 * name, after this id" — a page starts where the last one ended, whatever
 * happened to the list in between.
 *
 * Opaque on the wire. The app hands back what it was given and never reads it,
 * so what is inside can change without the app changing with it.
 */

export interface ListCursor {
  /** The name the list is sorted by, as the database compared it. */
  name: string;
  /** The tie-break: two children can share a name. */
  id: number;
}

export function encodeCursor(cursor: ListCursor): string {
  return Buffer.from(JSON.stringify([cursor.name, cursor.id]), "utf8").toString(
    "base64url",
  );
}

/**
 * The cursor a request carried, or `null` when it is missing or not one of
 * ours. A cursor that cannot be read starts the list from the top rather than
 * failing the request: the worst case is a page the reader has already seen.
 */
export function decodeCursor(
  raw: string | null | undefined,
): ListCursor | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(
      Buffer.from(raw, "base64url").toString("utf8"),
    );
    if (!Array.isArray(value) || value.length !== 2) return null;
    const [name, id] = value as [unknown, unknown];
    if (typeof name !== "string") return null;
    if (typeof id !== "number" || !Number.isInteger(id) || id <= 0) return null;
    return { name, id };
  } catch {
    return null;
  }
}
