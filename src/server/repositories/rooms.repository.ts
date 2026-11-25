import "server-only";

import { db } from "@/server/db";
/**
 * Data access for Rooms — Prisma queries against `rooms`, `room_kids`, `room_teachers`
 * (CLAUDE.md §6). "Inactive" rooms are soft-deleted (`deleted_at` set); deactivate/restore
 * toggle that, cascading to the membership pivots.
 */
import type { Prisma } from "@/generated/prisma/client";

import {
  resolveOrderBy,
  skipTake,
  type PageParams,
  type SortParams,
} from "./_shared";
import { releaseOtherRooms } from "./teachers.repository";

export interface RoomListFilters {
  search?: string;
  view: "active" | "inactive";
  /**
   * The only rooms this person may see. `undefined` = the whole school;
   * an empty array = nothing (a teacher with no room assigned).
   */
  roomIds?: number[];
}

/**
 * The rooms a teacher is assigned to, by their login user id.
 *
 * `room_teachers.user_id` holds the **`teachers.id`**, not the user id, so the
 * teacher record is resolved first. An unassigned teacher gets `[]`, which the
 * caller reads as "no rooms" rather than as "no restriction".
 */
export async function roomIdsForTeacherUser(
  teacherUserId: number,
): Promise<number[]> {
  const teacher = await db.teachers.findFirst({
    where: { user_id: teacherUserId, deleted_at: null },
    select: { id: true },
  });
  if (!teacher) return [];

  const links = await db.room_teachers.findMany({
    where: { user_id: teacher.id, deleted_at: null },
    select: { room_id: true },
  });
  return [...new Set(links.map((l) => Number(l.room_id)).filter(Boolean))];
}

export async function listRooms(
  filters: RoomListFilters,
  page: PageParams,
  sort?: SortParams,
) {
  const where: Prisma.roomsWhereInput = {
    deleted_at: filters.view === "inactive" ? { not: null } : null,
    ...(filters.search ? { name: { contains: filters.search } } : {}),
    ...(filters.roomIds ? { id: { in: filters.roomIds } } : {}),
  };
  const orderBy = resolveOrderBy<Prisma.roomsOrderByWithRelationInput>(
    sort,
    {
      name: (dir) => ({ name: dir }),
      room_type: (dir) => ({ room_type: dir }),
      capacity: (dir) => ({ capacity: dir }),
    },
    { updated_at: "desc" },
  );
  const [rows, total] = await Promise.all([
    db.rooms.findMany({
      where,
      orderBy,
      ...skipTake(page),
    }),
    db.rooms.count({ where }),
  ]);
  return { rows, total };
}

export function findRoom(id: number) {
  return db.rooms.findUnique({ where: { id } });
}

/** Map of roomId → count of assigned, non-deleted students (legacy assigned_students). */
export async function assignedCounts(
  roomIds: number[],
): Promise<Map<number, number>> {
  const counts = new Map<number, number>();
  if (roomIds.length === 0) return counts;

  const links = await db.room_kids.findMany({
    where: { room_id: { in: roomIds.map((r) => BigInt(r)) }, deleted_at: null },
    select: { room_id: true, user_id: true },
  });
  if (links.length === 0) return counts;

  const kidIds = [
    ...new Set(links.map((l) => Number(l.user_id)).filter(Boolean)),
  ];
  const validKids = await db.kids.findMany({
    where: { id: { in: kidIds.map((k) => BigInt(k)) }, deleted_at: null },
    select: { id: true },
  });
  const valid = new Set(validKids.map((k) => Number(k.id)));

  for (const link of links) {
    if (!valid.has(Number(link.user_id))) continue;
    const roomId = Number(link.room_id);
    counts.set(roomId, (counts.get(roomId) ?? 0) + 1);
  }
  return counts;
}

export async function createRoom(data: Prisma.roomsUncheckedCreateInput) {
  const room = await db.rooms.create({ data, select: { id: true } });
  return room.id;
}

export function updateRoom(id: number, data: Prisma.roomsUncheckedUpdateInput) {
  return db.rooms.update({ where: { id }, data });
}

/** Deactivate = soft-delete the room and its membership pivots. */
export async function deactivateRoom(id: number, actorId: number | null) {
  const now = new Date();
  const by = actorId === null ? null : BigInt(actorId);
  await db.rooms.update({
    where: { id },
    data: { deleted_at: now, deleted_by: by },
  });
  await db.room_kids.updateMany({
    where: { room_id: BigInt(id), deleted_at: null },
    data: { deleted_at: now, deleted_by: by },
  });
  await db.room_teachers.updateMany({
    where: { room_id: BigInt(id), deleted_at: null },
    data: { deleted_at: now, deleted_by: by },
  });
}

/** Activate = restore the room (membership pivots are re-managed via the Rooms UI). */
export function activateRoom(id: number) {
  return db.rooms.update({
    where: { id },
    data: { deleted_at: null, deleted_by: null },
  });
}

export async function roomStudents(
  roomId: number,
): Promise<{ id: number; name: string | null }[]> {
  const links = await db.room_kids.findMany({
    where: { room_id: BigInt(roomId), deleted_at: null },
    select: { user_id: true },
    orderBy: { id: "asc" },
  });
  const ids = links.map((l) => Number(l.user_id)).filter(Boolean);
  if (ids.length === 0) return [];
  const kids = await db.kids.findMany({
    where: { id: { in: ids.map((i) => BigInt(i)) }, deleted_at: null },
    select: { id: true, name: true },
  });
  return kids.map((k) => ({ id: Number(k.id), name: k.name }));
}

/* ------------------------------ who is in a room ----------------------------- */

/** Every enrolled child, for the room's own picker. */
export async function studentOptions(): Promise<
  { id: number; name: string | null }[]
> {
  const rows = await db.kids.findMany({
    where: { deleted_at: null },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return rows.map((r) => ({ id: Number(r.id), name: r.name }));
}

/** Every member of staff, for the same picker. */
export async function staffOptions(): Promise<
  { id: number; name: string | null }[]
> {
  const rows = await db.teachers.findMany({
    where: { deleted_at: null },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return rows.map((r) => ({ id: Number(r.id), name: r.name }));
}

/**
 * Put exactly these children in this room.
 *
 * A child has one classroom and, if they go, one after-school room — the two
 * kinds live side by side, so a child ticked into Occupational Therapy keeps
 * their class. Within a kind it is a move: ticking a child into this classroom
 * takes them out of whichever classroom they were in.
 *
 * Children already in the room are left alone: re-saving must not fill the
 * assignment history with moves that never happened.
 */
export async function setRoomStudents(
  roomId: number,
  kidIds: number[],
  actorId: number | null,
): Promise<{ added: number; removed: number }> {
  const now = new Date();
  const by = actorId === null ? null : BigInt(actorId);

  const room = await db.rooms.findFirst({
    where: { id: roomId, deleted_at: null },
    select: { id: true, room_type: true },
  });
  if (!room) return { added: 0, removed: 0 };

  const wanted = [...new Set(kidIds.filter((id) => id > 0))];
  const current = await db.room_kids.findMany({
    where: { room_id: BigInt(roomId), deleted_at: null },
    select: { id: true, user_id: true },
  });
  const currentIds = new Set(
    current.map((l) => Number(l.user_id)).filter(Boolean),
  );

  const toAdd = wanted.filter((id) => !currentIds.has(id));
  const toRemove = current.filter((l) => !wanted.includes(Number(l.user_id)));

  if (toRemove.length > 0) {
    await db.room_kids.updateMany({
      where: { id: { in: toRemove.map((l) => l.id) } },
      data: { deleted_at: now, deleted_by: by },
    });
  }

  if (toAdd.length > 0) {
    /*
     * One room of each kind, and this end has to keep that too.
     *
     * A child has a classroom and, if they go, one after-school room — which the
     * child's own form has always kept by replacing links of the kind being set.
     * Filling a room from here must mean the same thing, or a morning spent
     * filling classrooms would leave children listed in two of them.
     */
    const sameKind = await db.rooms.findMany({
      where: {
        room_type: room.room_type,
        deleted_at: null,
        id: { not: roomId },
      },
      select: { id: true },
    });
    if (sameKind.length > 0) {
      await db.room_kids.updateMany({
        where: {
          user_id: { in: toAdd.map((id) => BigInt(id)) },
          room_id: { in: sameKind.map((r) => BigInt(r.id)) },
          deleted_at: null,
        },
        data: { deleted_at: now, deleted_by: by },
      });
    }

    await db.room_kids.createMany({
      data: toAdd.map((id) => ({
        room_id: BigInt(roomId),
        user_id: BigInt(id),
        added_by: by,
        // The day they joined, or the history's "Assigned on" is blank.
        created_at: now,
      })),
    });
  }

  return { added: toAdd.length, removed: toRemove.length };
}

/**
 * Put exactly these members of staff in this room.
 *
 * A room holds several teachers; a teacher holds one room. So naming somebody
 * here *moves* them: whatever room they were in before lets them go. Filling a
 * room from this end has to mean the same thing as picking the room on their own
 * record, or the two screens would disagree about where a person teaches.
 * `room_teachers.user_id` holds the `teachers.id`, and a member of staff is
 * `role = 2`.
 */
export async function setRoomTeachers(
  roomId: number,
  teacherIds: number[],
  actorId: number | null,
): Promise<{ added: number; removed: number }> {
  const now = new Date();
  const by = actorId === null ? null : BigInt(actorId);

  const wanted = [...new Set(teacherIds.filter((id) => id > 0))];
  const current = await db.room_teachers.findMany({
    where: { room_id: BigInt(roomId), deleted_at: null },
    select: { id: true, user_id: true, role: true },
  });
  const currentIds = new Set(
    current.map((l) => Number(l.user_id)).filter(Boolean),
  );

  const toAdd = wanted.filter((id) => !currentIds.has(id));
  const toRemove = current.filter((l) => !wanted.includes(Number(l.user_id)));

  if (toRemove.length > 0) {
    await db.room_teachers.updateMany({
      where: { id: { in: toRemove.map((l) => l.id) } },
      data: { deleted_at: now, deleted_by: by },
    });
  }

  if (toAdd.length > 0) {
    /* Out of their old room before into this one, so a teacher is never briefly
       in two. */
    await releaseOtherRooms(toAdd, roomId, actorId);
    await db.room_teachers.createMany({
      data: toAdd.map((id) => ({
        room_id: BigInt(roomId),
        user_id: BigInt(id),
        role: 2,
        added_by: by,
        created_at: now,
        updated_at: now,
      })),
    });
  }

  return { added: toAdd.length, removed: toRemove.length };
}

/* ----------------------------- assignment history ---------------------------- */

export interface HistoryFilters {
  search?: string;
  roomId?: number;
}

/** Paginated student room-assignment history (`room_kids`, including removed rows). */
export async function listAssignmentHistory(
  filters: HistoryFilters,
  page: PageParams,
  sort?: SortParams,
) {
  const where: Prisma.room_kidsWhereInput = {};
  if (filters.roomId) where.room_id = BigInt(filters.roomId);

  const orderBy = resolveOrderBy<Prisma.room_kidsOrderByWithRelationInput>(
    sort,
    {
      created_at: (dir) => ({ created_at: dir }),
      deleted_at: (dir) => ({ deleted_at: dir }),
    },
    { id: "desc" },
  );

  if (filters.search) {
    const [kidRows, roomRows] = await Promise.all([
      db.kids.findMany({
        where: { name: { contains: filters.search } },
        select: { id: true },
      }),
      db.rooms.findMany({
        where: { name: { contains: filters.search } },
        select: { id: true },
      }),
    ]);
    const kidIds = kidRows.map((k) => k.id);
    const roomIds = roomRows.map((r) => BigInt(r.id));
    if (kidIds.length === 0 && roomIds.length === 0) {
      return { rows: [], total: 0 };
    }
    where.OR = [
      ...(kidIds.length ? [{ user_id: { in: kidIds } }] : []),
      ...(roomIds.length ? [{ room_id: { in: roomIds } }] : []),
    ];
  }

  const [rows, total] = await Promise.all([
    db.room_kids.findMany({
      where,
      orderBy,
      ...skipTake(page),
    }),
    db.room_kids.count({ where }),
  ]);
  return { rows, total };
}

async function namesByBigIntId(
  table: "kids" | "users",
  ids: number[],
): Promise<Map<number, string | null>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const where = { id: { in: unique.map((i) => BigInt(i)) } };
  const rows =
    table === "kids"
      ? await db.kids.findMany({ where, select: { id: true, name: true } })
      : await db.users.findMany({ where, select: { id: true, name: true } });
  return new Map(rows.map((r) => [Number(r.id), r.name]));
}

export const kidNames = (ids: number[]) => namesByBigIntId("kids", ids);
export const userNames = (ids: number[]) => namesByBigIntId("users", ids);

/** Room names by id (rooms.id is a plain Int). */
export async function roomNames(
  ids: number[],
): Promise<Map<number, string | null>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const rows = await db.rooms.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true },
  });
  return new Map(rows.map((r) => [r.id, r.name]));
}

export async function roomTeachers(
  roomId: number,
): Promise<{ id: number; name: string | null; is_head: boolean }[]> {
  const links = await db.room_teachers.findMany({
    where: { room_id: BigInt(roomId), deleted_at: null },
    select: { user_id: true, role: true },
    orderBy: { id: "asc" },
  });
  const ids = links.map((l) => Number(l.user_id)).filter(Boolean);
  if (ids.length === 0) return [];
  const teachers = await db.teachers.findMany({
    where: { id: { in: ids.map((i) => BigInt(i)) }, deleted_at: null },
    select: { id: true, name: true },
  });
  const nameById = new Map(teachers.map((t) => [Number(t.id), t.name]));
  return links
    .filter((l) => nameById.has(Number(l.user_id)))
    .map((l) => ({
      id: Number(l.user_id),
      name: nameById.get(Number(l.user_id)) ?? null,
      is_head: l.role === 5,
    }));
}

/** Options for the history room filter — all rooms, including inactive ones. */
/**
 * Every room the history filter can be narrowed to.
 *
 * Deleted rooms are left out — they are gone. Inactive ones are kept on
 * purpose: this filters a record of moves that already happened, and a room
 * taken out of use this term still holds last term's history.
 */
export async function allRoomOptions() {
  const rows = await db.rooms.findMany({
    where: { deleted_at: null },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return rows.map((r) => ({ value: String(r.id), label: r.name }));
}
