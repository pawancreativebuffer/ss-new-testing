import "server-only";

import { db } from "@/server/db";
/**
 * Data access for Teachers / Staff — Prisma queries against `teachers`, `room_teachers`,
 * and `rooms` (CLAUDE.md §6). The linked login account lives in `users` (see
 * `users.repository`); the `teachers` table itself carries no email/created_by/updated_by
 * columns — only `deleted_by` for the soft-delete audit.
 */
import type { Prisma } from "@/generated/prisma/client";

import {
  notDeleted,
  resolveOrderBy,
  skipTake,
  type PageParams,
  type SortParams,
} from "./_shared";

export interface TeacherListFilters {
  search?: string;
  disease?: number;
  gender?: string;
  status?: number;
}

/** Sentinel the "Non Specific" gender option sends (legacy filters null values). */
const NONE = "non-specific";

function listWhere(filters: TeacherListFilters): Prisma.teachersWhereInput {
  return {
    deleted_at: null,
    ...(filters.disease !== undefined ? { disease: filters.disease } : {}),
    ...(filters.gender
      ? { gender: filters.gender === NONE ? null : filters.gender }
      : {}),
    ...(filters.status !== undefined ? { status: filters.status } : {}),
    ...(filters.search
      ? {
          OR: [
            { name: { contains: filters.search } },
            { department: { contains: filters.search } },
            { designation: { contains: filters.search } },
          ],
        }
      : {}),
  };
}

export async function listTeachers(
  filters: TeacherListFilters,
  page: PageParams,
  sort?: SortParams,
) {
  const where = listWhere(filters);
  const orderBy = resolveOrderBy<Prisma.teachersOrderByWithRelationInput>(
    sort,
    {
      name: (dir) => ({ name: dir }),
      department: (dir) => ({ department: dir }),
      designation: (dir) => ({ designation: dir }),
      joined: (dir) => ({ joining_date: dir }),
    },
    { name: "asc" },
  );
  const [rows, total] = await Promise.all([
    db.teachers.findMany({
      where,
      orderBy,
      ...skipTake(page),
    }),
    db.teachers.count({ where }),
  ]);
  return { rows, total };
}

export function findTeacher(id: number) {
  return db.teachers.findFirst({ where: { id: BigInt(id), ...notDeleted } });
}

/** Whether a non-deleted teacher already uses this Staff ID (optionally excluding one). */
export async function teacherIdExists(
  teacherId: string,
  exceptId?: number,
): Promise<boolean> {
  const row = await db.teachers.findFirst({
    where: {
      teacher_id: teacherId,
      deleted_at: null,
      ...(exceptId ? { id: { not: BigInt(exceptId) } } : {}),
    },
    select: { id: true },
  });
  return row !== null;
}

/**
 * Faithful port of the legacy `User::isPartTimeTeacher()` (CLAUDE.md §5): a Teacher is
 * "full-time" iff they are assigned to at least one Full-Time room (`rooms.room_type = 1`)
 * via a non-deleted `room_teachers` link. A Teacher with no `teachers` record is treated as
 * part-time (restricted). `userId` is the `users.id`; `room_teachers.user_id` references
 * `teachers.id` (legacy convention).
 */
export async function isTeacherPartTime(userId: number): Promise<boolean> {
  const teacher = await db.teachers.findFirst({
    where: { user_id: userId, deleted_at: null },
    select: { id: true },
  });
  if (!teacher) return true;

  const links = await db.room_teachers.findMany({
    where: { user_id: teacher.id, deleted_at: null },
    select: { room_id: true },
  });
  if (links.length === 0) return true;

  const roomIds = [
    ...new Set(links.map((l) => Number(l.room_id)).filter(Boolean)),
  ];
  const fullTimeRooms = await db.rooms.count({
    where: { id: { in: roomIds }, room_type: 1 },
  });
  return fullTimeRooms === 0;
}

export async function createTeacher(data: Prisma.teachersUncheckedCreateInput) {
  const teacher = await db.teachers.create({ data, select: { id: true } });
  return Number(teacher.id);
}

export function updateTeacher(
  id: number,
  data: Prisma.teachersUncheckedUpdateInput,
) {
  return db.teachers.update({ where: { id: BigInt(id) }, data });
}

/**
 * Removes a member of staff and everything recorded against them.
 *
 * Marked rather than erased, all the way down: attendance, payroll, rota and
 * the rest keep their history — a school still has to answer for hours it paid
 * for. Every read of those tables filters `deleted_at`, so a former member of
 * staff stops appearing on a shift without their record being thrown away.
 *
 * The two queue tables here — reminder emails and push tokens — are the one
 * exception, and they are not records: they are work that has not happened yet,
 * addressed to somebody who has gone.
 *
 * The `users` row goes with them. Without that, login only ever checked the
 * account and never the staff record, so somebody deleted here could sign
 * straight back in — which is what the legacy controller does and what was
 * missing here.
 *
 * `id` is the **teachers** row id; `userId` is their `users` row.
 */
export async function softDeleteTeacher(
  id: number,
  userId: number | null,
  actorId: number | null,
) {
  const now = new Date();
  const big = BigInt(id);
  const byBig = actorId === null ? null : BigInt(actorId);
  const byInt = actorId;
  const live = { deleted_at: null } as const;

  await db.$transaction([
    db.teachers.update({
      where: { id: big },
      data: { deleted_at: now, deleted_by: byBig },
    }),
    // Legacy convention: this column holds the teachers id, not a users id.
    db.room_teachers.updateMany({
      where: { user_id: big, ...live },
      data: { deleted_at: now, deleted_by: byBig },
    }),
    db.attendances.updateMany({
      where: { teacher_id: id, ...live },
      data: { deleted_at: now, deleted_by: byInt },
    }),
    db.salaries.updateMany({
      where: { teacher_id: id, ...live },
      data: { deleted_at: now, deleted_by: byInt },
    }),
    db.incidents.updateMany({
      where: { teacher_id: big, ...live },
      data: { deleted_at: now, deleted_by: byBig },
    }),
    db.conversations.updateMany({
      where: { teacher_id: big, ...live },
      data: { deleted_at: now },
    }),
    db.conversation_group.updateMany({
      where: { teacher_id: big, ...live },
      data: { deleted_at: now },
    }),

    db.teacher_shift_assignments.updateMany({
      where: { teacher_id: big, ...live },
      data: { deleted_at: now },
    }),

    // Not a record: a reminder email waiting to go out to somebody who has gone.
    db.attendance_overdues.deleteMany({ where: { teacher_id: big } }),
  ]);

  if (userId == null) return;

  const userBig = BigInt(userId);
  await db.$transaction([
    db.documents.updateMany({
      where: { user_id: userId, ...live },
      data: { deleted_at: now },
    }),
    db.notes.updateMany({
      where: { note_attendee_user_id: userBig, ...live },
      data: { deleted_at: now },
    }),
    db.messages.updateMany({
      where: {
        OR: [{ sender_id: userBig }, { receiver_id: userBig }],
        ...live,
      },
      data: { deleted_at: now },
    }),
    db.user_fcm_tokens.deleteMany({ where: { user_id: userId } }),
    db.users.updateMany({
      where: { id: userBig, ...live },
      data: { deleted_at: now, deleted_by: byInt, fcm_token: null },
    }),
  ]);
}

/* --------------------------- room / shift assignment -------------------------- */
// NOTE: `room_teachers.user_id` stores the **teachers.id** (legacy convention), and staff
// links use `role = 2`. `teacher_shift_assignments` stores both teachers.id + users.id.
//
// A member of staff is in **one** room — part-time or full-time, one — so every path that
// puts somebody in a room goes through `releaseOtherRooms` first: assignment is a move, not
// an addition. Nothing reads these links by role (a room's head, `role = 5`, is legacy data
// nothing writes any more), so a release lets go of whatever link it finds.

/** Active role-2 room ids currently assigned to a teacher (for edit prefill + diffing). */
export async function assignedRoomIds(teacherId: number): Promise<number[]> {
  const rows = await db.room_teachers.findMany({
    where: { user_id: BigInt(teacherId), role: 2, deleted_at: null },
    select: { room_id: true },
  });
  return [...new Set(rows.map((r) => Number(r.room_id)).filter(Boolean))];
}

/**
 * Take these members of staff out of every room but one.
 *
 * The room a teacher is in is theirs alone: a teacher put in the Butterfly room
 * this morning is no longer in the Therapy room, and the screens that ask "whose
 * children are these?" — attendance, messaging, notes, the dashboard — all read
 * the same links and would otherwise show two classrooms to somebody who teaches
 * in one. Pass `keepRoomId` as 0 to release every room.
 */
export async function releaseOtherRooms(
  teacherIds: number[],
  keepRoomId: number,
  actorId: number | null,
): Promise<number> {
  const ids = [...new Set(teacherIds.filter((id) => id > 0))];
  if (ids.length === 0) return 0;

  const now = new Date();
  const { count } = await db.room_teachers.updateMany({
    where: {
      user_id: { in: ids.map((id) => BigInt(id)) },
      deleted_at: null,
      ...(keepRoomId > 0 ? { room_id: { not: BigInt(keepRoomId) } } : {}),
    },
    data: {
      deleted_at: now,
      deleted_by: actorId === null ? null : BigInt(actorId),
    },
  });
  return count;
}

/** Create role-2 `room_teachers` links for a teacher (legacy store/update loop). */
export async function createRoomAssignments(
  teacherId: number,
  roomIds: number[],
  actorId: number | null,
): Promise<void> {
  if (roomIds.length === 0) return;
  const now = new Date();
  await db.room_teachers.createMany({
    data: roomIds.map((roomId) => ({
      user_id: BigInt(teacherId),
      room_id: BigInt(roomId),
      role: 2,
      added_by: actorId === null ? null : BigInt(actorId),
      created_at: now,
      updated_at: now,
    })),
  });
}

/**
 * Put a teacher in the room the staff form chose, and only that room.
 *
 * The form holds one room, so `roomIds` carries one or none. An existing link to
 * that same room is left as it is rather than cut and made again — saving the
 * form to change a phone number should not read, afterwards, as though the
 * teacher had just been moved into the room they were already in.
 */
export async function replaceRoomAssignments(
  teacherId: number,
  roomIds: number[],
  actorId: number | null,
): Promise<void> {
  const roomId = roomIds.find((id) => id > 0) ?? 0;
  await releaseOtherRooms([teacherId], roomId, actorId);
  if (roomId === 0) return;

  const held = await db.room_teachers.findFirst({
    where: {
      user_id: BigInt(teacherId),
      room_id: BigInt(roomId),
      deleted_at: null,
    },
    select: { id: true },
  });
  if (held) return;

  await createRoomAssignments(teacherId, [roomId], actorId);
}

/** Append a `teacher_shift_assignments` row (legacy always creates, never replaces). */
export async function createShiftAssignment(params: {
  teacherId: number;
  shiftId: number;
  userId: number;
  effectiveFrom: Date;
}): Promise<void> {
  const now = new Date();
  await db.teacher_shift_assignments.create({
    data: {
      teacher_id: BigInt(params.teacherId),
      shift_id: BigInt(params.shiftId),
      user_id: BigInt(params.userId),
      effective_from: params.effectiveFrom,
      created_at: now,
      updated_at: now,
    },
  });
}

/** Latest shift assignment for a teacher (edit prefill). */
/**
 * The shift a teacher was on for a given day.
 *
 * The assignment that had come into effect by that date — a teacher moved from
 * mornings to evenings in June should still read as mornings in May. This is
 * the only place that knows which shift a punch belongs to: `teachers.shift_id`
 * is a legacy column and is null for every row in the database, so anything
 * reading it was quietly getting no shift at all.
 */
export async function shiftIdForTeacherOn(
  teacherId: number,
  date: Date,
): Promise<number | null> {
  const row = await db.teacher_shift_assignments.findFirst({
    where: {
      teacher_id: BigInt(teacherId),
      deleted_at: null,
      effective_from: { lte: date },
    },
    orderBy: [{ effective_from: "desc" }, { id: "desc" }],
    select: { shift_id: true },
  });
  return row ? Number(row.shift_id) : null;
}

export function latestShiftAssignment(teacherId: number) {
  return db.teacher_shift_assignments.findFirst({
    where: { teacher_id: BigInt(teacherId), deleted_at: null },
    orderBy: { id: "desc" },
    select: { shift_id: true, effective_from: true },
  });
}

/**
 * The shift each of these people is on, in one pass.
 *
 * The single-teacher version above is right for a record being opened; asking it
 * once per row would be a query per member of staff every time the list is
 * drawn. Newest assignment wins, which is the same rule `latestShiftAssignment`
 * applies to one person.
 */
export async function latestShiftIdsByTeacher(
  teacherIds: number[],
): Promise<Map<number, number>> {
  const unique = [...new Set(teacherIds)].filter(Boolean);
  if (unique.length === 0) return new Map();

  const rows = await db.teacher_shift_assignments.findMany({
    where: {
      teacher_id: { in: unique.map((id) => BigInt(id)) },
      deleted_at: null,
    },
    orderBy: { id: "asc" },
    select: { teacher_id: true, shift_id: true },
  });

  // Ascending, so a later row simply overwrites an earlier one.
  const latest = new Map<number, number>();
  for (const row of rows) {
    if (row.teacher_id == null || row.shift_id == null) continue;
    latest.set(Number(row.teacher_id), Number(row.shift_id));
  }
  return latest;
}

/** The names of several shifts at once, keyed by id. */
export async function shiftNames(
  shiftIds: number[],
): Promise<Map<number, string | null>> {
  const unique = [...new Set(shiftIds)].filter(Boolean);
  if (unique.length === 0) return new Map();

  const rows = await db.shifts.findMany({
    where: { id: { in: unique.map((id) => BigInt(id)) }, deleted_at: null },
    select: { id: true, name: true },
  });
  return new Map(rows.map((row) => [Number(row.id), row.name]));
}

/**
 * A shift's own details — name and hours.
 *
 * The assignment row holds only an id, so a detail built from it could say a
 * member of staff is on shift 3 and nothing more. Nobody knows what shift 3 is.
 */
export function findShift(shiftId: number) {
  return db.shifts.findFirst({
    where: { id: BigInt(shiftId), deleted_at: null },
    select: { id: true, name: true, start_time: true, end_time: true },
  });
}

/** Active rooms for the Assign-Room picker (id · name · type for the Full/Part-Time label). */
export function activeRoomsForSelect() {
  return db.rooms.findMany({
    where: { deleted_at: null },
    select: { id: true, name: true, room_type: true },
    orderBy: { name: "asc" },
  });
}

/** Active shifts for the Choose-Shift picker. */
export function activeShiftsForSelect() {
  return db.shifts.findMany({
    where: { deleted_at: null },
    select: { id: true, name: true },
    orderBy: { id: "desc" },
  });
}

/** Map of teacherId → assigned full/part-time room names (read-only display). */
export async function roomNamesForTeachers(
  teacherIds: number[],
): Promise<Map<number, string[]>> {
  const result = new Map<number, string[]>();
  if (teacherIds.length === 0) return result;

  const links = await db.room_teachers.findMany({
    where: {
      user_id: { in: teacherIds.map((t) => BigInt(t)) },
      deleted_at: null,
    },
    select: { user_id: true, room_id: true },
  });
  if (links.length === 0) return result;

  const roomIds = [
    ...new Set(links.map((l) => Number(l.room_id)).filter(Boolean)),
  ];
  const rooms = await db.rooms.findMany({
    where: { id: { in: roomIds }, deleted_at: null },
    select: { id: true, name: true },
  });
  const roomById = new Map(rooms.map((r) => [r.id, r.name]));

  for (const link of links) {
    const teacherId = Number(link.user_id);
    const name = roomById.get(Number(link.room_id));
    if (!name) continue;
    const list = result.get(teacherId) ?? [];
    list.push(name);
    result.set(teacherId, list);
  }
  return result;
}
