import "server-only";

/**
 * Upcoming-shift reminder (legacy `shift:upcoming-shift-reminder` → `UpcomingShiftReminder`).
 * Runs daily. Finds `teacher_shift_assignments` whose `effective_from` is **tomorrow** and emails
 * the affected teacher their new shift. Legacy parity note: the legacy command hardcoded a single
 * recipient inbox (a bug); we email the **actual teacher** instead, with an optional
 * `SHIFT_REMINDER_RECIPIENT` override for parity testing.
 */
import { env } from "@/config/env";
import { logger } from "@/lib/logger";
import { db } from "@/server/db";
import { sendMail } from "@/server/email";
import { upcomingShiftReminderEmail } from "@/server/email/templates";

import type { JobResult } from "./types";

/** Tomorrow's date (America/New_York) as a UTC-midnight Date for a `@db.Date` comparison. */
function tomorrowEtRange(): { start: Date; end: Date; label: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = Number(parts.find((p) => p.type === "year")?.value);
  const m = Number(parts.find((p) => p.type === "month")?.value);
  const d = Number(parts.find((p) => p.type === "day")?.value);
  const start = new Date(Date.UTC(y, m - 1, d + 1));
  const end = new Date(Date.UTC(y, m - 1, d + 2));
  const label = `${start.getUTCMonth() + 1}/${start.getUTCDate()}/${start.getUTCFullYear()}`;
  return { start, end, label };
}

function hhmm(t: Date | string | null): string {
  if (!t) return "";
  const d = t instanceof Date ? t : new Date(`1970-01-01T${t}`);
  if (Number.isNaN(d.getTime())) return String(t);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

export async function runShiftUpcoming(): Promise<JobResult> {
  const { start, end, label } = tomorrowEtRange();
  const assignments = await db.teacher_shift_assignments.findMany({
    where: { effective_from: { gte: start, lt: end } },
  });

  let emailed = 0;
  for (const a of assignments) {
    try {
      const teacher = await db.teachers.findFirst({
        where: { id: a.teacher_id, deleted_at: null, status: 1 },
        select: { name: true },
      });
      if (!teacher) continue;
      const user = await db.users.findFirst({
        where: { id: a.user_id, deleted_at: null },
        select: { email: true, name: true },
      });
      const recipient = env.SHIFT_REMINDER_RECIPIENT || user?.email;
      if (!recipient) continue;
      const shift = await db.shifts.findFirst({
        where: { id: a.shift_id },
        select: { name: true, start_time: true, end_time: true },
      });

      const mail = upcomingShiftReminderEmail({
        teacherName: teacher.name ?? user?.name ?? "there",
        shiftName: shift?.name ?? "your shift",
        startTime: hhmm(shift?.start_time ?? null),
        endTime: hhmm(shift?.end_time ?? null),
        effectiveFrom: label,
      });
      const result = await sendMail({ to: recipient, ...mail });
      if (result.ok) emailed += 1;
    } catch (err) {
      logger.error("Upcoming-shift reminder failed", { id: Number(a.id), err });
    }
  }

  return {
    job: "shift-upcoming",
    processed: emailed,
    details: { effectiveFrom: label, assignments: assignments.length, emailed },
  };
}
