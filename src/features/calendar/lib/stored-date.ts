/**
 * The calendar's own dialect of dates.
 *
 * Marked days are stored with a **zero-indexed month** — January is `"00"`, so
 * a day in May 2026 sits under `2026-04-14`. The legacy builder wrote its keys
 * with `date.getMonth()` and never added the one back, and every row on file is
 * in that shape; the year grid already decodes it when it draws, and the phone
 * app speaks it too.
 *
 * The edit form did not, which is why a date picked there appeared a month later
 * on the grid — the day was saved, just not where anybody was looking for it.
 */

/** `2026-04-14` (stored) → `2026-05-14` (a real date). */
export function storedKeyToIso(key: string): string | null {
  const parts = key.split("-").map((p) => Number.parseInt(p, 10));
  if (parts.length !== 3 || !parts.every(Number.isFinite)) return null;
  const [year, storedMonth, day] = parts as [number, number, number];
  if (storedMonth < 0 || storedMonth > 11 || day < 1 || day > 31) return null;
  return `${year}-${pad(storedMonth + 1)}-${pad(day)}`;
}

/** And back: `2026-05-14` → `2026-04-14`. */
export function isoToStoredKey(iso: string): string | null {
  const parts = iso.split("-").map((p) => Number.parseInt(p, 10));
  if (parts.length !== 3 || !parts.every(Number.isFinite)) return null;
  const [year, month, day] = parts as [number, number, number];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${pad(month - 1)}-${pad(day)}`;
}

function pad(n: number): string {
  return `${n}`.padStart(2, "0");
}
