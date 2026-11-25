import "server-only";

/**
 * A reminder to the room's teachers when a child's goals have nothing for today.
 *
 * Paper is filled in as the day goes; a screen is easy to forget, and a blank
 * day found at the end of the quarter cannot be filled from memory. So in the
 * afternoon, on a school day, every child who came in and has active goals but
 * nothing recorded on any of them is named to their room's teachers — one
 * notification per teacher, however many children it covers.
 *
 * Suggested 15:30 ET, before pick-up. Safe to run twice: it only reads, and a
 * second run sends the same reminder again rather than anything new.
 */
import { logger } from "@/lib/logger";
import { db } from "@/server/db";
import * as attendanceRepo from "@/server/repositories/attendance.repository";
import * as repo from "@/server/repositories/goals.repository";
import { nowInAttendanceTz } from "@/features/attendance/clock";
import { isSchoolDay } from "@/features/attendance/services/expected-students";
import { GOAL_STATUS } from "@/features/goals/types";
import { SCREEN } from "@/features/notifications/lib/notification-screens";
import { notify } from "@/features/notifications/services/notifications.service";

import type { JobResult } from "./types";

/** Names in the body before the rest are counted instead. */
const NAMES_SHOWN = 3;

export async function runGoalReminders(day?: string): Promise<JobResult> {
  const date = day ?? nowInAttendanceTz().date;
  if (!(await isSchoolDay(date))) {
    return {
      job: "goal-reminders",
      processed: 0,
      details: { date, skipped: "not a school day" },
    };
  }

  const at = new Date(`${date}T00:00:00.000Z`);
  const goals = (await repo.goalsOverlapping(at, at)).filter(
    (goal) => goal.status === GOAL_STATUS.ACTIVE,
  );
  const kidIds = [...new Set(goals.map((goal) => Number(goal.kid_id)))];
  if (kidIds.length === 0) {
    return { job: "goal-reminders", processed: 0, details: { date } };
  }

  /* Only children who are here today — an absent child has nothing to record. */
  const present = new Set(
    (await attendanceRepo.presentStudentsOnDate(date, kidIds)).map((row) =>
      Number(row.kid_id),
    ),
  );
  const recorded = new Set(
    (
      await db.goal_entries.findMany({
        where: {
          student_goal_id: { in: goals.map((goal) => goal.id) },
          entry_date: at,
          deleted_at: null,
        },
        select: { student_goal_id: true },
        distinct: ["student_goal_id"],
      })
    ).map((row) => Number(row.student_goal_id)),
  );
  const kidOf = new Map(
    goals.map((goal) => [Number(goal.id), Number(goal.kid_id)]),
  );
  const done = new Set([...recorded].map((goalId) => kidOf.get(goalId)));
  const missing = kidIds.filter(
    (kidId) => present.has(kidId) && !done.has(kidId),
  );

  const names = await repo.kidNames(missing);
  const byTeacher = new Map<number, number[]>();
  for (const kidId of missing) {
    for (const teacher of await attendanceRepo.roomTeacherUserIdsForKid(
      kidId,
    )) {
      byTeacher.set(teacher, [...(byTeacher.get(teacher) ?? []), kidId]);
    }
  }

  let sent = 0;
  for (const [teacher, kids] of byTeacher) {
    const shown = kids
      .slice(0, NAMES_SHOWN)
      .map((id) => names.get(id) || "A student");
    const rest = kids.length - shown.length;
    const body = `Nothing recorded yet today for ${shown.join(", ")}${rest > 0 ? ` and ${rest} more` : ""}.`;
    try {
      await notify({
        receiverUserIds: [teacher],
        title: "Goal data missing today",
        body,
        data: { ...SCREEN.assessment(kids.length === 1 ? kids[0] : null) },
      });
      sent += 1;
    } catch (err) {
      logger.error(`goal-reminders: teacher ${teacher} not notified`, err);
    }
  }

  return {
    job: "goal-reminders",
    processed: sent,
    details: {
      date,
      students_missing: missing.length,
      teachers: byTeacher.size,
    },
  };
}
