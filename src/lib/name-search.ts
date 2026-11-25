/**
 * Whether a name answers what was typed into a search box.
 *
 * For lists the server builds in full and then cuts into pages. Searching has
 * to happen before the cut: matched after it — which is what the phone had to
 * do, because these endpoints took no search at all — a name could only ever
 * be found among the rows already loaded, and a name further down the range
 * was simply not there. Asked here, a search covers the whole range and the
 * page that comes back is a page of matches.
 *
 * Case-insensitive and on any part of the name, the way people type: "ann"
 * finds "Joanne". Nothing typed matches everything.
 */
export function matchesSearch(
  value: string | null | undefined,
  search: string | null | undefined,
): boolean {
  const query = search?.trim().toLowerCase();
  if (!query) return true;
  return (value ?? "").toLowerCase().includes(query);
}
