/**
 * What a school calendar is allowed to say.
 *
 * Three things the builder let through, each of which reads on the finished
 * calendar as something the school did not mean:
 *
 * A year has one first day and one last day. The marks are picked off the same
 * legend as every other kind of day, so nothing stopped an admin putting "first
 * day of school" on four of them — and the year grid draws a ring around every
 * one, which is four first days to anybody reading it.
 *
 * They are also not the same day. A year that starts and ends on one morning is
 * a typo, every time.
 *
 * And a marked day has to fall inside the year being drawn. The grid runs from
 * the month school starts for twelve months — September through August for a
 * year that opens in September — so a day marked in the August *before* it has
 * nowhere to be drawn and simply disappears. The day is saved; it is only
 * invisible, which is the worst way for this to fail.
 *
 * Kept apart from the form and the grid so both ends can ask the same
 * questions, and so these answers can be pinned by tests.
 */

/** A day as the builder holds it: a real date, and what it is marked with. */
export interface MarkedDay {
  /** `YYYY-MM-DD`, a real date — not the stored zero-indexed key. */
  date: string;
  types: string[];
}

/** The legend slugs a year may carry only once. */
export const FIRST_DAY = "firstDay";
export const LAST_DAY = "lastDay";

/** Every day carrying this mark, earliest first. */
export function daysMarked(days: MarkedDay[], type: string): string[] {
  return days
    .filter((d) => d.types.includes(type))
    .map((d) => d.date)
    .sort((a, b) => a.localeCompare(b));
}

/**
 * The mark moved to one day, taken off every other.
 *
 * What ticking "first day of school" should always have meant: a year has one,
 * so choosing it somewhere is choosing it *instead*, not as well.
 */
export function markOnlyOn(
  days: MarkedDay[],
  date: string,
  type: string,
): MarkedDay[] {
  const without = days
    .map((d) =>
      d.date === date ? d : { ...d, types: d.types.filter((t) => t !== type) },
    )
    .filter((d) => d.types.length > 0 || d.date === date);

  const existing = without.find((d) => d.date === date);
  if (!existing) return [...without, { date, types: [type] }];

  return without
    .map((d) =>
      d.date === date && !d.types.includes(type)
        ? { ...d, types: [...d.types, type] }
        : d,
    )
    .filter((d) => d.types.length > 0);
}

/**
 * The months the year grid draws, as `YYYY-MM`.
 *
 * Twelve of them, starting at the month school opens — the same ordering the
 * grid itself builds, which is why a day outside this list has no cell.
 */
export function schoolYearMonths(
  session: string,
  firstDayOfSchool: string,
): string[] {
  const year = Number.parseInt(session.split("-")[0] ?? "", 10);
  const startYear = Number.isFinite(year) ? year : new Date().getFullYear();

  const parsed = Number.parseInt(firstDayOfSchool.split("-")[1] ?? "", 10);
  const firstMonth = parsed >= 1 && parsed <= 12 ? parsed : 1;

  const months: string[] = [];
  for (let m = firstMonth; m <= 12; m++) {
    months.push(`${startYear}-${String(m).padStart(2, "0")}`);
  }
  for (let m = 1; m < firstMonth; m++) {
    months.push(`${startYear + 1}-${String(m).padStart(2, "0")}`);
  }
  return months;
}

/** The marked days that fall outside the year being drawn, earliest first. */
export function outsideSchoolYear(
  days: MarkedDay[],
  session: string,
  firstDayOfSchool: string,
): string[] {
  const months = new Set(schoolYearMonths(session, firstDayOfSchool));
  return days
    .map((d) => d.date)
    .filter((date) => !months.has(date.slice(0, 7)))
    .sort((a, b) => a.localeCompare(b));
}

/** What is wrong with this calendar, in words a person can act on. */
export function calendarProblems(
  days: MarkedDay[],
  session: string,
  firstDayOfSchool: string,
): string[] {
  const problems: string[] = [];

  const firsts = daysMarked(days, FIRST_DAY);
  const lasts = daysMarked(days, LAST_DAY);

  if (firsts.length > 1) {
    problems.push(
      `A year has one first day of school. It is marked on ${firsts.length} days: ${firsts.join(", ")}.`,
    );
  }
  if (lasts.length > 1) {
    problems.push(
      `A year has one last day of school. It is marked on ${lasts.length} days: ${lasts.join(", ")}.`,
    );
  }
  if (firsts.length > 0 && lasts.length > 0 && firsts[0] === lasts[0]) {
    problems.push(
      `The first and last day of school cannot both be ${firsts[0]}.`,
    );
  }

  const outside = outsideSchoolYear(days, session, firstDayOfSchool);
  if (outside.length > 0) {
    const months = schoolYearMonths(session, firstDayOfSchool);
    problems.push(
      `This calendar runs ${months[0]} to ${months[months.length - 1]}, so ${outside.join(", ")} cannot be drawn on it.`,
    );
  }

  return problems;
}
