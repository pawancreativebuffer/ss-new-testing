import "server-only";

/**
 * Who opened a child's goal records, and who took a copy away.
 *
 * Every report, sheet and download of a child's goals leaves a line in the
 * audit log — the person, the moment, what they opened and whose record it
 * was — so the office can answer "who has seen this child's data". The line
 * names the record by its id only; nothing from the report itself is written
 * to the log. A failed log line never stops the report.
 */
import { logActivity } from "@/server/audit/activity-log";
import type { AuthUser } from "@/types";

export type ReportKind =
  | "Goal report"
  | "Goal report (Excel)"
  | "Progress report (PDF)"
  | "Week as Word";

export async function logReportAccess(
  user: AuthUser,
  action: "viewed" | "downloaded",
  kidIds: number[],
  what: ReportKind,
  ids?: {
    student_goal_ids?: number[];
    group_id?: number | null;
    week?: string;
  },
): Promise<void> {
  await Promise.all(
    [...new Set(kidIds)].map((kidId) =>
      logActivity({
        actorId: user.id,
        model: "GoalReport",
        modelId: kidId,
        action,
        changes: { what, ...(ids ?? {}) },
      }),
    ),
  );
}
