/**
 * Half-yearly assessment "session/period" helpers — ports the legacy AssessmentController
 * period logic (CLAUDE.md §4, PHASE_5_PLAN §5a.3).
 *
 * Two periods per year: P1 = Jan–Jun, P2 = Jul–Dec. The period param is encoded as
 * `"YYYY-1"` / `"YYYY-2"`; the human label is e.g. `"Jan, 2023 - Jun, 2023"`.
 */

const MONTH_ABBR = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/** Earliest year offered in the period dropdown (legacy goes back to 2020). */
export const PERIOD_START_YEAR = 2020;

export interface AssessmentPeriod {
  /** Encoded value, e.g. "2023-1". */
  value: string;
  /** Display label, e.g. "Jan, 2023 - Jun, 2023". */
  label: string;
  year: number;
  /** 1 = Jan–Jun, 2 = Jul–Dec. */
  half: 1 | 2;
  /** 1-based month numbers covered by this period. */
  months: number[];
}

function periodLabel(year: number, half: 1 | 2): string {
  return half === 1
    ? `${MONTH_ABBR[0]}, ${year} - ${MONTH_ABBR[5]}, ${year}`
    : `${MONTH_ABBR[6]}, ${year} - ${MONTH_ABBR[11]}, ${year}`;
}

function periodMonths(half: 1 | 2): number[] {
  return half === 1 ? [1, 2, 3, 4, 5, 6] : [7, 8, 9, 10, 11, 12];
}

/** Build the period for a given year + half. */
export function makePeriod(year: number, half: 1 | 2): AssessmentPeriod {
  return {
    value: `${year}-${half}`,
    label: periodLabel(year, half),
    year,
    half,
    months: periodMonths(half),
  };
}

/** The current period, based on a reference date (defaults to "now"). */
export function currentPeriod(now: Date = new Date()): AssessmentPeriod {
  const year = now.getFullYear();
  const half: 1 | 2 = now.getMonth() <= 5 ? 1 : 2; // getMonth: 0–11
  return makePeriod(year, half);
}

/**
 * Parse a `"YYYY-1"` value into a period. Falls back to the current period when the value
 * is missing or malformed (legacy default behavior).
 */
export function parsePeriod(
  value: string | null | undefined,
  now: Date = new Date(),
): AssessmentPeriod {
  if (!value) return currentPeriod(now);
  const match = /^(\d{4})-([12])$/.exec(value.trim());
  if (!match) return currentPeriod(now);
  const year = Number(match[1]);
  const half = Number(match[2]) as 1 | 2;
  return makePeriod(year, half);
}

/**
 * All selectable periods, newest first, from the current period back to PERIOD_START_YEAR
 * (legacy `getAssessmentSession`). Future half-years are not offered.
 */
export function listPeriods(now: Date = new Date()): AssessmentPeriod[] {
  const current = currentPeriod(now);
  const periods: AssessmentPeriod[] = [];
  for (let year = current.year; year >= PERIOD_START_YEAR; year--) {
    const halves: (1 | 2)[] =
      year === current.year && current.half === 1 ? [1] : [2, 1];
    for (const half of halves) periods.push(makePeriod(year, half));
  }
  return periods;
}
