import "server-only";

/**
 * Daily Activity business logic — the unified per-student dashboard (legacy
 * `DailyActivityController`, CLAUDE.md §6). Three lists share one filter set
 * (student / session / date):
 *  - **Activity Summary** — students with *approved* (status 1) posts and/or notes in the window;
 *  - **Pending Media** — students with *pending* (status NULL) posts in the window;
 *  - **Pending Notes** — students with *pending* (status NULL) notes in the window.
 *
 * The date window follows the legacy: `Daily` = the given day; `Weekly` = that day's Monday→Sunday
 * week. Teachers are room-scoped (kids in their assigned rooms), consistent with the Media/Notes
 * services; admins/school-admins are unscoped.
 */
import { ROLE } from "@/config/constants";
import { kidScopeFor } from "@/server/rbac/access";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as repo from "@/server/repositories/daily-activity.repository";
import type {
  ActivityStatus,
  ActivityWindow,
} from "@/server/repositories/daily-activity.repository";
import {
  kidIdsInTeacherRooms,
  teacherByUserId,
} from "@/server/repositories/posts.repository";
import { nowInAttendanceTz } from "@/features/attendance/clock";
import type { AuthUser } from "@/types";

import type { DailyActivityQuery } from "../schemas";
import type { ActivitySession, DailyActivityRow } from "../types";

/* ---------------------------------- window --------------------------------- */

/* The school's day, not the server's. `nowInAttendanceTz` is what writes the
   attendance rows, and a server in UTC is four or five hours ahead of the
   school all evening — so this read tomorrow while the rows said today. */
function todayStr(): string {
  return nowInAttendanceTz().date;
}

/** Whole-day (UTC) bounds for `Daily`. */
function dayBounds(dateStr: string): ActivityWindow {
  return {
    start: new Date(`${dateStr}T00:00:00.000Z`),
    end: new Date(`${dateStr}T23:59:59.999Z`),
  };
}

/** Monday→Sunday (UTC) bounds around a date for `Weekly` (legacy `startOfWeek(MONDAY)`). */
function weekBounds(dateStr: string): ActivityWindow {
  const anchor = new Date(`${dateStr}T00:00:00.000Z`);
  const daysSinceMonday = (anchor.getUTCDay() + 6) % 7; // Sun=0 → 6, Mon=1 → 0, …
  const start = new Date(anchor);
  start.setUTCDate(anchor.getUTCDate() - daysSinceMonday);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 6);
  end.setUTCHours(23, 59, 59, 999);
  return { start, end };
}

function windowFor(session: ActivitySession, dateStr: string): ActivityWindow {
  return session === "Weekly" ? weekBounds(dateStr) : dayBounds(dateStr);
}

/* ---------------------------------- scoping -------------------------------- */

/**
 * Teacher room scope (kid ids), or undefined for the school admin (unscoped).
 *
 * Staff under a written role get the children their role reaches on Daily
 * activity — they must not fall through to "unscoped" with the office.
 */
async function kidScopeForUser(user: AuthUser): Promise<number[] | undefined> {
  if (user.role === ROLE.CUSTOM) {
    const kids = await kidScopeFor(user, "daily_activity");
    if (kids === undefined) return undefined;
    return kids.length > 0 ? kids : [-1];
  }
  if (user.role !== ROLE.TEACHER) return undefined;
  const teacher = await teacherByUserId(user.id);
  if (!teacher) return [-1];
  const kids = await kidIdsInTeacherRooms(Number(teacher.id));
  return kids.length > 0 ? kids : [-1];
}

/* --------------------------------- assembly -------------------------------- */

interface CountSpec {
  /** Post status to count for the Activity column (omit to skip posts). */
  postStatus?: ActivityStatus;
  /** Note status to count for the Activity column (omit to skip notes). */
  noteStatus?: ActivityStatus;
}

/** Resolve the page of student rows + Activity counts + room names. */
async function assemble(
  userIds: number[],
  scope: number[] | undefined,
  spec: CountSpec,
  window: ActivityWindow | null,
  query: DailyActivityQuery,
): Promise<PageResult<DailyActivityRow>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const { rows, total } = await repo.listKidsByUserIds(
    userIds,
    scope,
    page,
    query.search?.trim() || undefined,
  );
  const kidIds = rows.map((r) => Number(r.id));
  const uids = rows.map((r) => Number(r.user_id)).filter(Number.isFinite);

  const [roomNames, postCounts, noteCounts] = await Promise.all([
    repo.roomNamesByKidIds(kidIds),
    spec.postStatus !== undefined
      ? repo.postCountsByUser(window, spec.postStatus, uids)
      : Promise.resolve(new Map<number, number>()),
    spec.noteStatus !== undefined
      ? repo.noteCountsByAttendee(window, spec.noteStatus, uids)
      : Promise.resolve(new Map<number, number>()),
  ]);

  const items: DailyActivityRow[] = rows.map((k) => {
    const uid = Number(k.user_id);
    return {
      id: Number(k.id),
      student_user_id: uid,
      name: k.name,
      room_name: roomNames.get(Number(k.id)) ?? "N/A",
      media_count: postCounts.get(uid) ?? 0,
      notes_count: noteCounts.get(uid) ?? 0,
    };
  });
  return pageResult(items, total, page);
}

/* ----------------------------------- lists --------------------------------- */

/**
 * Approved media and notes together, for one window.
 *
 * The portal shows the two apart now, but this is what older phone builds ask
 * for and they must keep working: an app already on somebody's phone cannot be
 * changed by a deploy.
 */
export async function listActivitySummary(
  query: DailyActivityQuery,
  user: AuthUser,
): Promise<PageResult<DailyActivityRow>> {
  const window = windowFor(query.session, query.date ?? todayStr());
  const [postIds, noteIds, scope] = await Promise.all([
    repo.postUserIds(window, 1, query.student_id),
    repo.noteAttendeeIds(window, 1, query.student_id),
    kidScopeForUser(user),
  ]);
  return assemble(
    [...postIds, ...noteIds],
    scope,
    { postStatus: 1, noteStatus: 1 },
    window,
    query,
  );
}

/**
 * Approved Media — students whose posts for the window have been approved.
 *
 * Date-scoped, unlike the pending queues: what has been approved is a record of
 * a day, and "everything ever approved" is not a thing anybody asks for. The
 * two approved views were one combined summary until now, which put a
 * photograph and a note in the same row and left no way to look at either on
 * its own — the same reason the pending ones were always two.
 */
export async function listApprovedMedia(
  query: DailyActivityQuery,
  user: AuthUser,
): Promise<PageResult<DailyActivityRow>> {
  const window = windowFor(query.session, query.date ?? todayStr());
  const [postIds, scope] = await Promise.all([
    repo.postUserIds(window, 1, query.student_id),
    kidScopeForUser(user),
  ]);
  return assemble(postIds, scope, { postStatus: 1 }, window, query);
}

/** Approved Notes — students whose notes for the window have been approved. */
export async function listApprovedNotes(
  query: DailyActivityQuery,
  user: AuthUser,
): Promise<PageResult<DailyActivityRow>> {
  const window = windowFor(query.session, query.date ?? todayStr());
  const [noteIds, scope] = await Promise.all([
    repo.noteAttendeeIds(window, 1, query.student_id),
    kidScopeForUser(user),
  ]);
  return assemble(noteIds, scope, { noteStatus: 1 }, window, query);
}

/**
 * Pending Media — students with pending (unapproved) posts. This is an **all-time backlog**, not
 * a date-scoped view: an item pending from weeks ago still needs review, so the date/session
 * filter is intentionally not applied here (only the optional student filter). This keeps the
 * queue consistent with the dashboard "Pending Approvals" panel that links here.
 */
export async function listPendingMedia(
  query: DailyActivityQuery,
  user: AuthUser,
): Promise<PageResult<DailyActivityRow>> {
  const [postIds, scope] = await Promise.all([
    repo.postUserIds(null, null, query.student_id),
    kidScopeForUser(user),
  ]);
  return assemble(postIds, scope, { postStatus: null }, null, query);
}

/** Pending Notes — students with pending (unapproved) notes (all-time backlog; see above). */
export async function listPendingNotes(
  query: DailyActivityQuery,
  user: AuthUser,
): Promise<PageResult<DailyActivityRow>> {
  const [noteIds, scope] = await Promise.all([
    repo.noteAttendeeIds(null, null, query.student_id),
    kidScopeForUser(user),
  ]);
  return assemble(noteIds, scope, { noteStatus: null }, null, query);
}

/** The number on each tab. */
export async function pendingMediaCount(
  query: DailyActivityQuery,
  user: AuthUser,
): Promise<number> {
  return (await listPendingMedia(query, user)).total;
}

export async function pendingNotesCount(
  query: DailyActivityQuery,
  user: AuthUser,
): Promise<number> {
  return (await listPendingNotes(query, user)).total;
}

export async function approvedMediaCount(
  query: DailyActivityQuery,
  user: AuthUser,
): Promise<number> {
  return (await listApprovedMedia(query, user)).total;
}

export async function approvedNotesCount(
  query: DailyActivityQuery,
  user: AuthUser,
): Promise<number> {
  return (await listApprovedNotes(query, user)).total;
}
