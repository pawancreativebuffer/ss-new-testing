/**
 * A search box's text, as the middle of a `LIKE` pattern.
 *
 * `%` and `_` are wildcards, and the box passes them straight through: typing a
 * single `%` matched every row in the table, and an `_` quietly matched a
 * character the person did not type. Nobody is attacking anything — the values
 * are bound parameters either way — the result was simply not the search they
 * asked for. The escape character is a backslash, which MySQL uses by default
 * and so has to be escaped first.
 */
export function likeTerm(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}
