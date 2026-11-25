import "server-only";

/**
 * Drops the keys a request did not carry.
 *
 * `undefined` means "this form did not mention it", which is not the same as
 * "empty". Prisma reads an absent key as leave-alone and an explicit `null` as
 * clear, so this is the difference between an update that changes what it was
 * given and one that erases everything it was not.
 *
 * Every update that builds its columns from a parsed form needs this. The phone
 * app sends only the fields its own screens have, and a form that omits a field
 * was never saying "empty this" — but the services wrote every column on every
 * save, so one edit from a phone quietly emptied the rest of the record. Use it
 * on updates only: on a create, an absent column really is empty.
 */
export function onlyGiven<T extends object>(data: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(data).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

/**
 * A field that was sent but left blank is `null`; one that was not sent stays
 * absent.
 *
 * The counterpart to `onlyGiven`: clearing a box is a real instruction and must
 * survive, while silence must not be mistaken for it.
 */
export function cleanField(
  v: string | null | undefined,
): string | null | undefined {
  if (v === undefined) return undefined;
  const t = (v ?? "").trim();
  return t === "" ? null : t;
}

/** The same, as a date. */
export function dateField(
  v: string | null | undefined,
): Date | null | undefined {
  const t = cleanField(v);
  if (t === undefined) return undefined;
  return t ? new Date(t) : null;
}
