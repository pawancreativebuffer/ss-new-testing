import { format } from "date-fns";

import { attendsOn } from "@/features/students/lib/attend-days";

import type { AttendancePoint } from "../types";

/**
 * A teacher's own month, as the phone's "My Attendance" card counts it.
 *
 * The web dashboard gave a teacher the whole staff room instead — "0 of 40
 * signed in" — numbers about colleagues that the phone never shows them, and
 * nothing about their own days. Weekends — and a part-timer's days off — are
 * left blank rather than missed, and nothing before the day they joined
 * counts against them.
 */
export function myAttendanceMonth(
  days: string[],
  signedIn: Set<string>,
  joined: string | null,
  /** Weekdays worked, "1,3,5"; null is every weekday. */
  workDays: string | null = null,
): { present: number; missed: number; monthly: AttendancePoint[] } {
  let present = 0;
  let missed = 0;
  const monthly = days.map((date) => {
    const d = new Date(`${date}T00:00:00`);
    const label = format(d, "d");
    const full = format(d, "MMM d");
    if (joined && date < joined) {
      return { date, label, full, present: 0, absent: 0 };
    }
    const offDay = !attendsOn(workDays, date);
    const wasIn = signedIn.has(date);
    if (wasIn) present += 1;
    // Missed is a working day with no sign-in — a Saturday worked does not cancel it.
    if (!wasIn && !offDay) missed += 1;
    return {
      date,
      label,
      full,
      present: wasIn ? 1 : 0,
      absent: !wasIn && !offDay ? 1 : 0,
    };
  });
  return { present, missed, monthly };
}
