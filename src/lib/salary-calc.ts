/**
 * Payroll salary calculation — a faithful, pure port of the legacy
 * `schoolManagement\PayrollController::index` per teacher-day computation (CLAUDE.md §8).
 *
 * Given a teacher's shift envelope, first check-in / last check-out, and total minutes
 * worked for a day, it derives the in/out punctuality status, the regular vs overtime split,
 * and the day's regular + overtime pay for the teacher's salary type (Hourly / Weekly /
 * Monthly). Weekend exclusion and calendar "closed" holidays feed the Weekly/Monthly
 * per-day rate exactly as the legacy controller computed them.
 *
 * No DB or React access — the caller supplies `spentMinutes`, `holidays`, and times.
 */
import { parseDateTime, parseTimeToMinutes } from "@/lib/time";

export type SalaryType = "Hourly" | "Weekly" | "Monthly" | string | null;

export interface SalaryDayInput {
  /** `yyyy-MM-dd`. */
  date: string;
  /** Shift start/end as `HH:mm` / `h:mm A`; legacy fallbacks 07:50 / 15:50. */
  startTime: string | null;
  endTime: string | null;
  /** Shift length in hours; legacy fallback 8. */
  shiftHours: number | null;
  /** First check-in / last check-out stored datetime strings for the day. */
  intime: string | null;
  outtime: string | null;
  /** Sum of `totaltime` (minutes) across the day's punches. */
  spentMinutes: number;
  /** Teacher base salary (legacy casts to int). */
  salary: number;
  salaryType: SalaryType;
  /** "Closed" calendar days for the relevant month/week (legacy `getHolidayCount`). */
  holidays: number;
}

export type StatusKind = "Early" | "Late" | "On-Time" | "Not Completed" | "N/A";

export interface SalaryDayResult {
  instatus: StatusKind;
  /** Human "{h}h {m}m" magnitude for Early/Late/Not-Completed, else "". */
  instatusDetail: string;
  outstatus: StatusKind;
  outstatusDetail: string;
  timestatus: "Completed" | "Not Completed";
  regularMinutes: number;
  overtimeMinutes: number;
  /** "{h}h {m}m" labels. */
  totalHours: string;
  overtime: string;
  /** Numbers rounded to cents (legacy `number_format(…, 2)`). */
  todaySalary: number;
  overtimeSalary: number;
}

const DEFAULT_START = "07:50";
const DEFAULT_END = "15:50";
const DEFAULT_SHIFT_HOURS = 8;

/** Minutes-since-midnight of a stored `intime`/`outtime` datetime string, or null. */
function clockMinutes(value: string | null): number | null {
  const d = parseDateTime(value);
  if (!d) return null;
  return d.getHours() * 60 + d.getMinutes();
}

/** Format a minute magnitude as the legacy "{h}h {m}m" / "{h}h" / "{m}m". */
function hm(totalMinutes: number): string {
  const m = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(m / 60);
  const min = m % 60;
  if (h > 0 && min > 0) return `${h}h ${min}m`;
  if (h > 0) return `${h}h`;
  return `${min}m`;
}

/** Count Mon–Fri days in the month containing `date` (legacy CarbonPeriod reject weekends). */
export function weekdaysInMonth(date: string): number {
  const d = new Date(`${date}T00:00:00Z`);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  let count = 0;
  for (let day = 1; ; day += 1) {
    const cur = new Date(Date.UTC(year, month, day));
    if (cur.getUTCMonth() !== month) break;
    const dow = cur.getUTCDay();
    if (dow !== 0 && dow !== 6) count += 1;
  }
  return count;
}

/**
 * How many days a salary is spread over.
 *
 * A closed day is taken off the divisor, which is the legacy sum. What the
 * legacy sum did not survive is a holiday count as long as the period itself:
 * the divisor went to zero or below, the day's rate went to zero with it, and
 * every monthly-salaried teacher's page read $0.00 for a day they had worked —
 * silently, as if that were the answer. A count that swallows the whole period
 * is bad data (a calendar marked closed for the month, say), and a day that was
 * worked is a day that is paid, so the period's own length is used instead.
 */
function workingDays(periodDays: number, holidays: number): number {
  const days = periodDays - Math.max(0, holidays);
  return days > 0 ? days : Math.max(1, periodDays);
}

/** Per-minute pay rate for the teacher's salary type (legacy index math). */
function perMinuteRate(input: SalaryDayInput, shiftHours: number): number {
  const salary = Math.trunc(input.salary || 0);
  if (input.salaryType === "Hourly") {
    return salary / 60; // oneHrsSalary = salary; per-minute = salary / 60
  }
  if (input.salaryType === "Weekly") {
    const oneDay = salary / workingDays(5, input.holidays);
    return oneDay / shiftHours / 60;
  }
  // Monthly (and any other / null type) — weekday count of the month minus holidays.
  const oneDay =
    salary / workingDays(weekdaysInMonth(input.date), input.holidays);
  return oneDay / shiftHours / 60;
}

export function calculateSalaryDay(input: SalaryDayInput): SalaryDayResult {
  /*
   * A shift of no hours is no shift at all.
   *
   * `??` only catches a missing value, so a legacy `shifts.shift_hours` of 0
   * came straight through and the day's pay was divided by it: the page showed
   * "$NaN" and the payroll export wrote "NaN" into the file. The fallback is
   * for an unusable number as much as for a missing one.
   */
  const shiftHours =
    input.shiftHours != null && input.shiftHours > 0
      ? input.shiftHours
      : DEFAULT_SHIFT_HOURS;
  const totalMinutes = shiftHours * 60;
  const startMin = parseTimeToMinutes(input.startTime ?? DEFAULT_START) ?? 0;
  const endMin = parseTimeToMinutes(input.endTime ?? DEFAULT_END) ?? 0;
  const inMin = clockMinutes(input.intime);
  const outMin = clockMinutes(input.outtime);
  const spent = Math.max(0, Math.round(input.spentMinutes));

  // In-status -----------------------------------------------------------------
  let instatus: StatusKind = "N/A";
  let instatusDetail = "";
  if (inMin !== null) {
    instatusDetail = hm(Math.abs(inMin - startMin));
    if (inMin < startMin) instatus = "Early";
    else if (inMin > startMin) instatus = "Late";
    else {
      instatus = "On-Time";
      instatusDetail = "";
    }
  }

  // Out-status + regular/overtime split --------------------------------------
  let outstatus: StatusKind = "N/A";
  let outstatusDetail = "";
  let timestatus: "Completed" | "Not Completed" = "Not Completed";
  let regularMinutes = 0;
  let overtimeMinutes = 0;

  if (spent === 0) {
    outstatus = "N/A";
  } else if (outMin !== null && outMin < endMin) {
    outstatus = "Early";
    outstatusDetail = hm(endMin - outMin);
    regularMinutes = spent;
  } else if (outMin !== null && outMin >= endMin) {
    outstatus = "On-Time";
    overtimeMinutes = Math.max(0, spent - totalMinutes);
    regularMinutes = Math.min(spent, totalMinutes);
  } else {
    outstatus = "Not Completed";
    outstatusDetail = hm(Math.max(0, totalMinutes - spent));
    regularMinutes = spent;
  }

  /*
   * Completed means the hours are done.
   *
   * The legacy portal decided this a different way: any late arrival, or an
   * exit that was not exactly on time, marked the whole day Not Completed —
   * so somebody who came ten minutes late, worked eight hours and stayed past
   * the end read as if they had not worked their day. It was the first thing
   * the school queried.
   *
   * Late and Early are answers of their own and are still shown in the In and
   * Out columns, where they belong. This column answers one question: were the
   * shift's minutes worked. Pay is untouched — the regular/overtime split above
   * is the same as it always was.
   */
  timestatus = spent >= totalMinutes ? "Completed" : "Not Completed";

  const perMinute = perMinuteRate(input, shiftHours);
  const todaySalary = round2(regularMinutes * perMinute);
  const overtimeSalary = round2(overtimeMinutes * perMinute);

  return {
    instatus,
    instatusDetail,
    outstatus,
    outstatusDetail,
    timestatus,
    regularMinutes,
    overtimeMinutes,
    totalHours: hm(regularMinutes),
    overtime: hm(overtimeMinutes),
    todaySalary,
    overtimeSalary,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Count "closed" calendar holidays for a salary period, reproducing the legacy
 * `getHolidayCount` quirk: stored `specialDays` keys carry a 0-indexed month, so the
 * effective date is `year-(month+1)-day`. Monthly counts the whole month; Weekly counts the
 * Mon–Sun week containing `date`. Returns 0 for Hourly / unknown types.
 */
export function holidayCount(
  date: string,
  salaryType: SalaryType,
  specialDays: Record<string, string[]> | null | undefined,
): number {
  if (!specialDays) return 0;
  const normalize = (key: string): string | null => {
    const parts = key.split("-");
    if (parts.length !== 3) return null;
    const year = parts[0];
    const month = String(Number(parts[1]) + 1).padStart(2, "0");
    const day = String(Number(parts[2])).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  if (salaryType === "Monthly") {
    const targetMonth = date.slice(0, 7); // YYYY-MM
    let count = 0;
    for (const [key, events] of Object.entries(specialDays)) {
      const norm = normalize(key);
      if (norm && events.includes("closed") && norm.startsWith(targetMonth)) {
        count += 1;
      }
    }
    return count;
  }

  if (salaryType === "Weekly") {
    const { start, end } = weekRange(date);
    let count = 0;
    for (const [key, events] of Object.entries(specialDays)) {
      const norm = normalize(key);
      if (norm && events.includes("closed") && norm >= start && norm <= end) {
        count += 1;
      }
    }
    return count;
  }

  return 0;
}

/** Mon–Sun week range (inclusive, `yyyy-MM-dd`) containing `date` — legacy startOfWeek. */
function weekRange(date: string): { start: string; end: string } {
  const d = new Date(`${date}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // 0 = Monday
  const start = new Date(d);
  start.setUTCDate(d.getUTCDate() - dow);
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 6);
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  return { start: iso(start), end: iso(end) };
}
