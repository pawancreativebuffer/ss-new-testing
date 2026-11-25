import "server-only";

/**
 * Every student's week at a glance — who has been filled in and who is waiting.
 *
 * The weekly sheet opens one child at a time; the office needs the other view
 * first: a row per student and assessment for the quarter the week falls in,
 * and for each day of the week whether it was filled in, partly filled in,
 * still waiting, a day off, or not here yet. A child enrolled in a room with no
 * assessment this quarter is listed too, since that is a gap of its own.
 */
import * as attendanceRepo from "@/server/repositories/attendance.repository";
import * as repo from "@/server/repositories/goals.repository";
import { expectedKidIds } from "@/features/attendance/services/expected-students";
import { attendsOn } from "@/features/students/lib/attend-days";
import type { AuthUser } from "@/types";

import { addDays, isoDay, mondayOf, parseDay, today } from "../lib/goal-math";
import { GOAL_STATUS } from "../types";
import { readableKidIds } from "./goals.service";

/**
 * What a day says.
 *
 * `done` every goal recorded · `partial` some · `pending` none, and the day has
 * come · `absent` marked absent in attendance with nothing recorded · `off` a
 * day status such as NO SCHOOL on every goal · `upcoming` still ahead ·
 * `none` no goal of this assessment runs on that day.
 */
export type RosterDayState =
  | "done"
  | "partial"
  | "pending"
  | "absent"
  | "off"
  | "upcoming"
  | "none";

export interface RosterDay {
  date: string;
  state: RosterDayState;
  /** Goals recorded that day, out of the goals running that day. */
  done: number;
  total: number;
  /** The day status's word when the day is `off` — "NO SCHOOL", "Field trip". */
  label: string | null;
}

export interface RosterRow {
  kid_id: number;
  student_name: string;
  room_name: string | null;
  /** Null when the student has no assessment this quarter. */
  group_id: number | null;
  title: string | null;
  goal_count: number;
  days: RosterDay[];
  /** Days that have come and still need something recorded. */
  pending: number;
}

export interface WeekRoster {
  week_of: string;
  days: string[];
  quarter: {
    id: number;
    name: string;
    start_date: string;
    end_date: string;
  } | null;
  rows: RosterRow[];
}

export async function weekRoster(
  date: string | undefined,
  user: AuthUser,
): Promise<WeekRoster> {
  const anchor = date ? parseDay(date) : today();
  const monday = mondayOf(anchor);
  const days = [0, 1, 2, 3, 4].map((offset) => isoDay(addDays(monday, offset)));
  const friday = addDays(monday, 4);

  /*
   * The quarter the week belongs to: the one the chosen date is in, else the
   * one any weekday of the week falls in.
   *
   * Going by the week alone lost quarters that start on a weekend — choosing
   * one put the date on its first day, a Saturday, whose Monday-to-Friday is
   * the week before the quarter, and the list came back empty.
   */
  const allQuarters = await repo.quarters(null);
  const quarterRow =
    allQuarters.find((q) => q.start_date <= anchor && q.end_date >= anchor) ??
    allQuarters.find((q) => q.start_date <= friday && q.end_date >= monday);
  if (!quarterRow) {
    return { week_of: isoDay(monday), days, quarter: null, rows: [] };
  }
  const quarter = {
    id: Number(quarterRow.id),
    name: quarterRow.name,
    start_date: isoDay(quarterRow.start_date),
    end_date: isoDay(quarterRow.end_date),
  };

  const scope = await readableKidIds(user, "goal_week");
  const groups = await repo.activeGroupsForQuarter(
    { start_date: quarterRow.start_date, end_date: quarterRow.end_date },
    scope,
  );
  const goals = (
    await repo.goalsInGroups(groups.map((g) => Number(g.id)))
  ).filter((goal) => goal.status === GOAL_STATUS.ACTIVE);

  /* Enrolled children with no assessment this quarter are listed as a gap. */
  const enrolled = await expectedKidIds();
  const inScope = (id: number) => scope === undefined || scope.includes(id);
  const withGroups = new Set(groups.map((g) => Number(g.kid_id)));
  const bare = enrolled.filter((id) => inScope(id) && !withGroups.has(id));
  const kidIds = [...new Set([...withGroups, ...bare])];

  const [names, rooms, entries, absences, statuses, attendDays] =
    await Promise.all([
      repo.kidNames(kidIds),
      attendanceRepo.roomsForKids(kidIds),
      repo.entriesForGoalsBetween(
        goals.map((goal) => Number(goal.id)),
        monday,
        friday,
      ),
      attendanceRepo.absentDaysForKids(kidIds, days[0]!, days[4]!),
      repo.dayStatuses(),
      attendanceRepo.attendDaysForKids(kidIds),
    ]);
  const statusLabel = new Map(statuses.map((s) => [s.code, s.label]));

  /* goal id → day → its entries' day statuses (empty array: worked on). */
  const recorded = new Map<number, Map<string, (string | null)[]>>();
  for (const entry of entries) {
    const goalId = Number(entry.student_goal_id);
    const day = isoDay(entry.entry_date);
    const byDay = recorded.get(goalId) ?? new Map<string, (string | null)[]>();
    byDay.set(day, [...(byDay.get(day) ?? []), entry.day_status]);
    recorded.set(goalId, byDay);
  }

  const now = isoDay(today());
  const rows: RosterRow[] = [];

  for (const group of groups) {
    const kidId = Number(group.kid_id);
    const groupGoals = goals.filter(
      (goal) => Number(goal.group_id) === Number(group.id),
    );
    const rosterDays: RosterDay[] = days.map((day) => {
      const at = parseDay(day);
      const running = groupGoals.filter(
        (goal) =>
          goal.start_date <= at &&
          (goal.due_date === null || goal.due_date >= at),
      );
      if (running.length === 0) {
        return { date: day, state: "none", done: 0, total: 0, label: null };
      }
      const withEntries = running.filter((goal) =>
        recorded.get(Number(goal.id))?.has(day),
      );
      const done = withEntries.length;
      const total = running.length;
      if (done === 0) {
        /* Not one of the days this student attends: nothing is waiting. */
        if (!attendsOn(attendDays.get(kidId), day)) {
          return {
            date: day,
            state: "off",
            done,
            total,
            label: "Not scheduled",
          };
        }
        if (absences.get(kidId)?.has(day)) {
          return {
            date: day,
            state: "absent",
            done,
            total,
            label: statusLabel.get("absent") ?? "Absent",
          };
        }
        return {
          date: day,
          state: day > now ? "upcoming" : "pending",
          done,
          total,
          label: null,
        };
      }
      if (done < total)
        return { date: day, state: "partial", done, total, label: null };
      /* Every goal said why rather than carrying work: a day off. */
      const offCodes = withEntries.flatMap(
        (goal) =>
          recorded.get(Number(goal.id))?.get(day)?.filter(Boolean) ?? [],
      );
      const allOff = withEntries.every((goal) =>
        (recorded.get(Number(goal.id))?.get(day) ?? []).some(Boolean),
      );
      if (allOff) {
        const code = offCodes[0] ?? null;
        return {
          date: day,
          state: "off",
          done,
          total,
          label: code ? (statusLabel.get(code) ?? code) : null,
        };
      }
      return { date: day, state: "done", done, total, label: null };
    });

    rows.push({
      kid_id: kidId,
      student_name: names.get(kidId) || "—",
      room_name: rooms.get(kidId)?.room_name ?? null,
      group_id: Number(group.id),
      title: group.title,
      goal_count: groupGoals.length,
      days: rosterDays,
      pending: rosterDays.filter(
        (d) => d.state === "pending" || d.state === "partial",
      ).length,
    });
  }

  for (const kidId of bare) {
    rows.push({
      kid_id: kidId,
      student_name: names.get(kidId) || "—",
      room_name: rooms.get(kidId)?.room_name ?? null,
      group_id: null,
      title: null,
      goal_count: 0,
      days: days.map((day) => ({
        date: day,
        state: "none",
        done: 0,
        total: 0,
        label: null,
      })),
      pending: 0,
    });
  }

  rows.sort(
    (a, b) =>
      a.student_name.localeCompare(b.student_name) ||
      (a.group_id ?? Infinity) - (b.group_id ?? Infinity),
  );

  return { week_of: isoDay(monday), days, quarter, rows };
}
