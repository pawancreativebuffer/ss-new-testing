/**
 * Reading an allowlist that a request supplies the key for.
 *
 * Sortable columns are kept as object literals — `{ name: …, guardian: … }` —
 * and were read with `map[sortBy]`. An object literal answers for everything it
 * inherits too, so `sortBy=__proto__` came back with an object rather than a
 * builder and calling it threw; `valueOf` and `hasOwnProperty` reached Prisma as
 * if they were columns. Either way the caller got a 500 from a list endpoint,
 * where the whole point of an allowlist is that a column it does not know is
 * ignored and the default order stands.
 *
 * This lives apart from the repositories because they import `server-only`,
 * which a test cannot load — and the rule is worth a test of its own.
 */
export function fromAllowlist<T>(
  map: Record<string, T>,
  key: string | undefined | null,
): T | undefined {
  if (!key) return undefined;
  return Object.hasOwn(map, key) ? map[key] : undefined;
}
