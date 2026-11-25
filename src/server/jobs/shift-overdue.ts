import "server-only";

/**
 * Incomplete-shift check (legacy `shift:check-overdue` → `CheckShiftHours`). For each active
 * teacher, if the **last three working days** (weekends excluded, before today, status=1, not
 * already alerted) were each clocked in **>30 minutes late** vs the shift start, email the
 * teacher (`IncompleteShiftMail`) and record the trigger in `attendance_overdues` so we don't
 * re-alert. Runs daily. The attendance selection is a faithful port of the legacy SQL (the time
 * math + correlated subquery are kept in raw SQL).
 */
import { logger } from "@/lib/logger";
import { db } from "@/server/db";
import { sendMail } from "@/server/email";
import { incompleteShiftEmail } from "@/server/email/templates";

import type { JobResult } from "./types";

interface OverdueRow {
  id: bigint;
  date: Date | string;
  intime: string | null;
  shift_name: string | null;
}

/** m/d/Y from a Date or yyyy-MM-dd string. */
function usDate(d: Date | string): string {
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return String(d);
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}/${date.getUTCFullYear()}`;
}

export async function runShiftOverdue(): Promise<JobResult> {
  const teachers = await db.teachers.findMany({
    where: { deleted_at: null, status: 1 },
    select: { id: true, user_id: true, name: true },
  });

  let emailed = 0;
  for (const teacher of teachers) {
    if (!teacher.user_id) continue;
    const user = await db.users.findFirst({
      where: {
        id: BigInt(teacher.user_id),
        deleted_at: null,
        type: { not: "" },
      },
      select: { email: true, name: true },
    });
    if (!user?.email) continue;

    const teacherId = Number(teacher.id);
    let rows: OverdueRow[];
    try {
      rows = await db.$queryRaw<OverdueRow[]>`
        SELECT a.id, a.date, a.intime, s.name AS shift_name
        FROM attendances a
        LEFT JOIN shifts s
          ON a.shift_id = s.id AND s.is_active = 1 AND s.deleted_at IS NULL
        WHERE a.teacher_id = ${teacherId}
          AND DAYOFWEEK(a.date) NOT IN (1, 7)
          AND a.date < CURDATE()
          AND a.status = 1
          AND a.date > (
            SELECT COALESCE(MAX(email_trigger_date), '1970-01-01')
            FROM attendance_overdues WHERE teacher_id = ${teacherId}
          )
          AND TIMESTAMPDIFF(MINUTE, s.start_time, a.intime) > 30
        ORDER BY a.date DESC
        LIMIT 3
      `;
    } catch (err) {
      logger.error("Shift-overdue query failed", { teacherId, err });
      continue;
    }

    // Legacy parity: only alert when exactly the last 3 working days are all overdue.
    if (rows.length !== 3) continue;

    const mail = incompleteShiftEmail({
      teacherName: user.name ?? teacher.name ?? "there",
      rows: rows.map((r) => ({
        date: usDate(r.date),
        intime: r.intime ?? "—",
        shiftName: r.shift_name ?? "—",
      })),
    });
    const result = await sendMail({ to: user.email, ...mail });
    if (result.ok) {
      // Record the trigger so we don't re-alert (legacy `AttendanceOverdue::create`).
      await db.attendance_overdues.create({
        data: {
          teacher_id: teacher.id,
          email_trigger_date: new Date(),
          created_at: new Date(),
          updated_at: new Date(),
        },
      });
      emailed += 1;
    }
  }

  return { job: "shift-overdue", processed: emailed, details: { emailed } };
}
