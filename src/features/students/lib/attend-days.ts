/**
 * The days of the week a student attends.
 *
 * Stored on the student as ISO weekday numbers — 1 Monday to 5 Friday —
 * comma-separated ("1,2,3,4"). Nothing stored means every weekday, which is
 * what every student enrolled before this existed keeps.
 *
 * Pure, so the web, the server and the tests read it the same way.
 */

export const SCHOOL_WEEKDAYS = [
  { value: 1, label: "Mon", name: "Monday" },
  { value: 2, label: "Tue", name: "Tuesday" },
  { value: 3, label: "Wed", name: "Wednesday" },
  { value: 4, label: "Thu", name: "Thursday" },
  { value: 5, label: "Fri", name: "Friday" },
] as const;

const EVERY_WEEKDAY = SCHOOL_WEEKDAYS.map((d) => d.value);

/** The days a stored value names — every weekday when nothing is stored. */
export function parseAttendDays(raw: string | null | undefined): number[] {
  const days = [
    ...new Set(
      (raw ?? "")
        .split(",")
        .map((part) => Number(part.trim()))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 5),
    ),
  ].sort((a, b) => a - b);
  return days.length > 0 ? days : [...EVERY_WEEKDAY];
}

/**
 * What to store for these days: `null` for every weekday — the default, so a
 * student on a full week reads the same as one never given a schedule.
 */
export function formatAttendDays(days: readonly number[]): string | null {
  const picked = parseAttendDays(days.join(","));
  return picked.length === EVERY_WEEKDAY.length ? null : picked.join(",");
}

/** The ISO weekday (1 Monday … 7 Sunday) of a `YYYY-MM-DD` date. */
export function isoWeekday(isoDate: string): number {
  const day = new Date(`${isoDate}T00:00:00.000Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

/** Whether a student with these days is due in on this date. */
export function attendsOn(
  raw: string | null | undefined,
  isoDate: string,
): boolean {
  return parseAttendDays(raw).includes(isoWeekday(isoDate));
}

/** "Mon, Tue, Wed, Thu" — or "Every weekday". */
export function attendDaysLabel(raw: string | null | undefined): string {
  const days = parseAttendDays(raw);
  if (days.length === EVERY_WEEKDAY.length) return "Every weekday";
  return days
    .map((d) => SCHOOL_WEEKDAYS.find((w) => w.value === d)?.label)
    .join(", ");
}
