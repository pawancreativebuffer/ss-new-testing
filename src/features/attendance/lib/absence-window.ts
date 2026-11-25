import type { AttendanceNow } from "@/features/attendance/clock";

/**
 * The hour after which a child who has not been dropped off is absent.
 *
 * The school's own clock, not the server's. Ten in the morning is the line the
 * office draws: the register is taken, the late drop-offs are in, and a child
 * still missing at that point is missing for the day — which is what lets the
 * Absent list answer *today* instead of only answering tomorrow.
 *
 * One number, in one place: the list a teacher reads at half past ten and the
 * job that writes the day down at night must not disagree about who was absent.
 */
export const ABSENT_CUTOFF_HOUR = 10;

/**
 * Is the day's cutoff already behind us?
 *
 * A day in the past is entirely behind it, whatever the clock says now. Today
 * is behind it only from the cutoff hour onwards — before that, a child whose
 * parent is still in traffic is not absent, they are just not here yet. A day
 * still to come is never behind it.
 */
export function cutoffPassed(
  now: AttendanceNow,
  date: string,
  cutoffHour: number = ABSENT_CUTOFF_HOUR,
): boolean {
  if (date < now.date) return true;
  if (date > now.date) return false;
  return now.hour >= cutoffHour;
}

/** Saturday and Sunday are nobody's school day. */
export function isWeekend(date: string): boolean {
  const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return weekday === 0 || weekday === 6;
}

/**
 * What the list says about a child the day has not accounted for yet.
 *
 * The note column is the only place a row can explain itself, and these rows
 * have no note of their own — nobody wrote them, the clock did. It says which
 * hour the school is going by, so the reader knows the child is missing rather
 * than merely late.
 */
export function notArrivedNote(
  cutoffHour: number = ABSENT_CUTOFF_HOUR,
): string {
  const suffix = cutoffHour < 12 ? "AM" : "PM";
  return `No drop-off recorded by ${cutoffHour % 12 || 12}:00 ${suffix}.`;
}
