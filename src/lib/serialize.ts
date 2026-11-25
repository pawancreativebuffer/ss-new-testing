/**
 * Serialization helpers for turning Prisma rows (which use `BigInt` ids and `Date`
 * columns) into JSON-safe, client-serializable values. Server components cannot pass
 * `BigInt` to client components, so feature services map rows to plain DTOs using these.
 *
 * Pure functions — no React, no side effects.
 */

/** Prisma `BigInt`/number → JSON-safe number (or null). */
export function num(v: bigint | number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  return typeof v === "bigint" ? Number(v) : v;
}

/** A required numeric id (throws on null) — for primary keys. */
export function id(v: bigint | number): number {
  return typeof v === "bigint" ? Number(v) : v;
}

/**
 * `Date` → ISO 8601 string (or null).
 *
 * An unreadable date reads as no date. MySQL keeps `0000-00-00` in these
 * columns — the driver hands that back as an Invalid Date, and asking one for
 * its ISO string throws `RangeError: Invalid time value`. A record with a
 * nonsense joining date then took the whole page down instead of showing a dash
 * on one line.
 */
export function iso(v: Date | null | undefined): string | null {
  if (!v || Number.isNaN(v.getTime())) return null;
  return v.toISOString();
}

/** `Date` (a `@db.Date` column) → `yyyy-MM-dd` string (or null). */
export function dateOnly(v: Date | null | undefined): string | null {
  if (!v || Number.isNaN(v.getTime())) return null;
  return v.toISOString().slice(0, 10);
}

/** JSON replacer that coerces any `BigInt` to a number (for `JSON.stringify`). */
export function bigintReplacer(_key: string, value: unknown): unknown {
  return typeof value === "bigint" ? Number(value) : value;
}
