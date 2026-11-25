import "server-only";

import { db } from "@/server/db";
/**
 * Data access for the Daily Activity dashboard (legacy `DailyActivityController`, CLAUDE.md §6).
 * The three lists (Activity Summary / Pending Media / Pending Notes) are all **per-student**
 * views over `posts` (media) and `notes` inside a date window:
 *  - a student appears when they have posts (`posts.user_id`) and/or notes
 *    (`notes.note_attendee_user_id`) matching `kids.user_id` with the relevant status in the
 *    window (approved = 1 for the summary; pending = NULL for the two approval queues);
 *  - the "Room Name" is the student's assigned **full-time** room (`room_type = 1`), resolved
 *    through `room_kids.user_id = kids.id` (legacy `RoomKids::where('user_id', $data->id)`).
 */
import type { Prisma } from "@/generated/prisma/client";

import { skipTake, type PageParams } from "./_shared";

/** 1 = approved (Activity Summary); null = pending (approval queues). */
export type ActivityStatus = 1 | null;

export interface ActivityWindow {
  start: Date;
  end: Date;
}

/**
 * Distinct `posts.user_id` (= kids.user_id) with `status`. A `null` window means no date
 * restriction — used by the pending-approval queues, which are an all-time backlog rather than
 * a date-scoped daily view.
 */
export async function postUserIds(
  window: ActivityWindow | null,
  status: ActivityStatus,
  studentUserId?: number,
): Promise<number[]> {
  const rows = await db.posts.findMany({
    where: {
      deleted_at: null,
      status,
      ...(window ? { created_at: { gte: window.start, lte: window.end } } : {}),
      ...(studentUserId ? { user_id: BigInt(studentUserId) } : {}),
    },
    select: { user_id: true },
    distinct: ["user_id"],
  });
  return rows
    .map((r) => Number(r.user_id))
    .filter((n) => Number.isFinite(n) && n > 0);
}

/**
 * Distinct `notes.note_attendee_user_id` (= kids.user_id) with `status`. A `null` window means
 * no date restriction (all-time pending backlog).
 */
export async function noteAttendeeIds(
  window: ActivityWindow | null,
  status: ActivityStatus,
  studentUserId?: number,
): Promise<number[]> {
  const rows = await db.notes.findMany({
    where: {
      deleted_at: null,
      status,
      ...(window ? { note_date: { gte: window.start, lte: window.end } } : {}),
      ...(studentUserId
        ? { note_attendee_user_id: BigInt(studentUserId) }
        : {}),
    },
    select: { note_attendee_user_id: true },
    distinct: ["note_attendee_user_id"],
  });
  return rows
    .map((r) => Number(r.note_attendee_user_id))
    .filter((n) => Number.isFinite(n) && n > 0);
}

/**
 * Page of kids (by their linked `user_id`), optionally restricted to a teacher's
 * room scope and to a name — the search box above the table.
 */
export async function listKidsByUserIds(
  userIds: number[],
  kidScope: number[] | undefined,
  page: PageParams,
  search?: string,
): Promise<{
  rows: { id: bigint; user_id: string | null; name: string | null }[];
  total: number;
}> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return { rows: [], total: 0 };
  const where: Prisma.kidsWhereInput = {
    deleted_at: null,
    user_id: { in: unique.map((n) => String(n)) },
    ...(kidScope ? { id: { in: kidScope.map((n) => BigInt(n)) } } : {}),
    ...(search ? { name: { contains: search } } : {}),
  };
  const [rows, total] = await Promise.all([
    db.kids.findMany({
      where,
      select: { id: true, user_id: true, name: true },
      orderBy: { name: "asc" },
      ...skipTake(page),
    }),
    db.kids.count({ where }),
  ]);
  return { rows, total };
}

/**
 * Map kid id → assigned full-time room name (legacy `room_name` add-column): the kid's
 * `room_kids` link (`room_kids.user_id = kids.id`) to a `rooms` row with `room_type = 1`.
 */
export async function roomNamesByKidIds(
  kidIds: number[],
): Promise<Map<number, string>> {
  const map = new Map<number, string>();
  if (kidIds.length === 0) return map;
  const links = await db.room_kids.findMany({
    where: { user_id: { in: kidIds.map((n) => BigInt(n)) }, deleted_at: null },
    select: { user_id: true, room_id: true },
  });
  const roomIds = [
    ...new Set(
      links.map((l) => Number(l.room_id)).filter((n) => Number.isFinite(n)),
    ),
  ];
  if (roomIds.length === 0) return map;
  const rooms = await db.rooms.findMany({
    where: { id: { in: roomIds }, room_type: 1, deleted_at: null },
    select: { id: true, name: true },
  });
  const roomNameById = new Map<number, string>();
  for (const r of rooms) roomNameById.set(Number(r.id), r.name);
  for (const l of links) {
    const kidId = Number(l.user_id);
    const roomName = roomNameById.get(Number(l.room_id));
    if (roomName && !map.has(kidId)) map.set(kidId, roomName);
  }
  return map;
}

/** Per-`user_id` count of posts with `status` (optionally in the window). */
export async function postCountsByUser(
  window: ActivityWindow | null,
  status: ActivityStatus,
  userIds: number[],
): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  if (userIds.length === 0) return map;
  const grouped = await db.posts.groupBy({
    by: ["user_id"],
    where: {
      deleted_at: null,
      status,
      ...(window ? { created_at: { gte: window.start, lte: window.end } } : {}),
      user_id: { in: userIds.map((n) => BigInt(n)) },
    },
    _count: { _all: true },
  });
  for (const g of grouped) {
    if (g.user_id != null) map.set(Number(g.user_id), g._count._all);
  }
  return map;
}

/** Per-`note_attendee_user_id` count of notes with `status` (optionally in the window). */
export async function noteCountsByAttendee(
  window: ActivityWindow | null,
  status: ActivityStatus,
  userIds: number[],
): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  if (userIds.length === 0) return map;
  const grouped = await db.notes.groupBy({
    by: ["note_attendee_user_id"],
    where: {
      deleted_at: null,
      status,
      ...(window ? { note_date: { gte: window.start, lte: window.end } } : {}),
      note_attendee_user_id: { in: userIds.map((n) => BigInt(n)) },
    },
    _count: { _all: true },
  });
  for (const g of grouped) {
    if (g.note_attendee_user_id != null) {
      map.set(Number(g.note_attendee_user_id), g._count._all);
    }
  }
  return map;
}
