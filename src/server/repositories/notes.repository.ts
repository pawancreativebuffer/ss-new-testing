import "server-only";

import { db } from "@/server/db";
/**
 * Data access for Notes — `notes` + `note_likes` (CLAUDE.md §6). A note is addressed to a
 * student's linked user account: `notes.note_attendee_user_id` (BigInt) matches
 * `kids.user_id` (a VARCHAR holding the numeric user id), and the display name is the kid's
 * `guardian_name`. Notes are **soft-deleted** (`deleted_at`). Role scoping mirrors the legacy
 * `NoteController`: teachers see notes for kids in their assigned rooms
 * (`room_teachers.user_id = teachers.id` → `room_kids.user_id = kids.id` → `kids.user_id`).
 */
import type { Prisma } from "@/generated/prisma/client";

import {
  resolveOrderBy,
  skipTake,
  type PageParams,
  type SortParams,
} from "./_shared";

export interface NoteListFilters {
  /** Restrict to these attendee user ids (teacher/parent/kid scope). */
  attendeeUserIds?: number[];
  /** Single attendee filter (student dropdown). */
  attendeeUserId?: number;
  /** Parent/Kid see approved notes only (legacy `status = 1`). */
  approvedOnly?: boolean;
  /** Daily Activity: only pending (un-actioned) notes (`status IS NULL`). */
  pendingOnly?: boolean;
  /** One standing: 0 = pending (`status IS NULL`), 1 = approved, 2 = rejected. */
  status?: number;
  /** Written on or after this day, `YYYY-MM-DD` (the note's own date). */
  startDate?: string;
  /** Written on or before this day. */
  endDate?: string;
  /** Written by this account — `notes.note_created_user_id`. */
  createdByUserId?: number;
  /** Written by any of these accounts (the office, which is several people). */
  createdByUserIds?: number[];
  search?: string;
}

export type NoteRow = NonNullable<Awaited<ReturnType<typeof findNote>>>;

export async function listNotes(
  filters: NoteListFilters,
  page: PageParams,
  sort?: SortParams,
) {
  const where: Prisma.notesWhereInput = {
    deleted_at: null,
    ...(filters.approvedOnly ? { status: 1 } : {}),
    ...(filters.pendingOnly ? { status: null } : {}),
    ...(filters.status === undefined
      ? {}
      : filters.status === 0
        ? { status: null }
        : { status: filters.status }),
    ...(filters.attendeeUserId
      ? { note_attendee_user_id: BigInt(filters.attendeeUserId) }
      : filters.attendeeUserIds
        ? {
            note_attendee_user_id: {
              in: filters.attendeeUserIds.map((n) => BigInt(n)),
            },
          }
        : {}),
    ...(filters.createdByUserId
      ? { note_created_user_id: BigInt(filters.createdByUserId) }
      : filters.createdByUserIds
        ? {
            note_created_user_id: {
              in: filters.createdByUserIds.map((n) => BigInt(n)),
            },
          }
        : {}),
    ...(filters.startDate || filters.endDate
      ? {
          note_date: {
            ...(filters.startDate
              ? { gte: new Date(`${filters.startDate}T00:00:00.000Z`) }
              : {}),
            // `note_date` is a DATE column, so the day itself is the boundary.
            ...(filters.endDate
              ? { lte: new Date(`${filters.endDate}T00:00:00.000Z`) }
              : {}),
          },
        }
      : {}),
    ...(filters.search
      ? {
          OR: [
            { title: { contains: filters.search } },
            { description: { contains: filters.search } },
          ],
        }
      : {}),
  };
  const orderBy = resolveOrderBy<Prisma.notesOrderByWithRelationInput>(
    sort,
    {
      title: (dir) => ({ title: dir }),
      description: (dir) => ({ description: dir }),
      note_date: (dir) => ({ note_date: dir }),
      status: (dir) => ({ status: dir }),
    },
    { id: "desc" },
  );
  const [rows, total] = await Promise.all([
    db.notes.findMany({ where, orderBy, ...skipTake(page) }),
    db.notes.count({ where }),
  ]);
  return { rows, total };
}

export function findNote(id: number) {
  return db.notes.findFirst({ where: { id: BigInt(id), deleted_at: null } });
}

/* ------------------------------- enrichment -------------------------------- */

/** Map user id → name + image (note sender). */
export async function usersByIds(
  ids: number[],
): Promise<Map<number, { name: string | null; image: string | null }>> {
  const map = new Map<number, { name: string | null; image: string | null }>();
  if (ids.length === 0) return map;
  const rows = await db.users.findMany({
    where: { id: { in: ids.map((n) => BigInt(n)) } },
    select: { id: true, name: true, image: true },
  });
  for (const r of rows) map.set(Number(r.id), { name: r.name, image: r.image });
  return map;
}

/** Map kids.user_id (numeric) → guardian/name/image (note receiver). */
export async function kidsByUserIds(
  userIds: number[],
): Promise<
  Map<
    number,
    { guardian_name: string | null; name: string | null; image: string | null }
  >
> {
  const map = new Map<
    number,
    { guardian_name: string | null; name: string | null; image: string | null }
  >();
  if (userIds.length === 0) return map;
  const rows = await db.kids.findMany({
    where: { user_id: { in: userIds.map((n) => String(n)) } },
    select: { user_id: true, guardian_name: true, name: true, image: true },
  });
  for (const r of rows) {
    const uid = Number(r.user_id);
    if (Number.isFinite(uid)) {
      map.set(uid, {
        guardian_name: r.guardian_name,
        name: r.name,
        image: r.image,
      });
    }
  }
  return map;
}

/**
 * How many people have liked each note.
 *
 * Counted from the likes themselves rather than read off `notes.like_count`:
 * that column is a running total kept by hand, and a total kept by hand drifts
 * — the media comments' one already reads below zero on old rows. The likes
 * cannot lie.
 */
export async function likeCountMap(
  noteIds: number[],
): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  if (noteIds.length === 0) return map;
  const rows = await db.note_likes.groupBy({
    by: ["note_id"],
    where: { note_id: { in: noteIds.map((n) => BigInt(n)) } },
    _count: { _all: true },
  });
  for (const row of rows) {
    if (row.note_id != null) map.set(Number(row.note_id), row._count._all);
  }
  return map;
}

/** Note ids the given user has liked (for the `is_liked` flag). */
export async function likedNoteIds(
  noteIds: number[],
  userId: number,
): Promise<Set<number>> {
  if (noteIds.length === 0) return new Set();
  const rows = await db.note_likes.findMany({
    where: {
      note_id: { in: noteIds.map((n) => BigInt(n)) },
      user_id: BigInt(userId),
    },
    select: { note_id: true },
  });
  return new Set(rows.map((r) => Number(r.note_id)));
}

/* --------------------------------- writes ---------------------------------- */

export async function createNote(data: Prisma.notesUncheckedCreateInput) {
  const row = await db.notes.create({ data, select: { id: true } });
  return Number(row.id);
}

export function updateNote(id: number, data: Prisma.notesUncheckedUpdateInput) {
  return db.notes.update({ where: { id: BigInt(id) }, data });
}

export function setStatus(
  id: number,
  status: number,
  rejectReason: string | null,
  actorId: number | null,
) {
  return db.notes.update({
    where: { id: BigInt(id) },
    data: {
      status,
      reject_reason: rejectReason,
      updated_by: actorId ? BigInt(actorId) : null,
      updated_at: new Date(),
    },
  });
}

/** Bulk-approve all pending notes for one attendee (Daily Activity "approve all"). */
export function bulkApproveForAttendee(
  attendeeUserId: number,
  actorId: number | null,
) {
  return db.notes.updateMany({
    where: {
      note_attendee_user_id: BigInt(attendeeUserId),
      status: null,
      deleted_at: null,
    },
    data: {
      status: 1,
      updated_by: actorId ? BigInt(actorId) : null,
      updated_at: new Date(),
    },
  });
}

export function softDeleteNote(id: number, actorId: number | null) {
  return db.notes.update({
    where: { id: BigInt(id) },
    data: {
      deleted_at: new Date(),
      updated_by: actorId ? BigInt(actorId) : null,
    },
  });
}

/* ---------------------------------- likes ---------------------------------- */

export function findNoteLike(noteId: number, userId: number) {
  return db.note_likes.findFirst({
    where: { note_id: BigInt(noteId), user_id: BigInt(userId) },
  });
}

/**
 * Like or unlike, and say what the note's count is now.
 *
 * The toggle is decided here rather than from what the caller last saw: a
 * heart tapped twice before the first answer came back used to send "like"
 * twice, and the second call — finding the row already there — did nothing,
 * so the two taps cancelled out somewhere else instead of here.
 */
export async function setNoteLike(
  noteId: number,
  userId: number,
  like?: boolean,
): Promise<{ liked: boolean; like_count: number }> {
  return db.$transaction(async (tx) => {
    // Serialises two fast taps against each other — nothing else can hold this
    // row while the second one decides what to write. The same shape a post's
    // heart uses.
    await tx.$queryRaw`SELECT id FROM notes WHERE id = ${noteId} FOR UPDATE`;

    const existing = await tx.note_likes.findFirst({
      where: { note_id: BigInt(noteId), user_id: BigInt(userId) },
      select: { id: true },
    });
    const next = like ?? existing == null;

    await tx.note_likes.deleteMany({
      where: { note_id: BigInt(noteId), user_id: BigInt(userId) },
    });
    if (next) {
      const now = new Date();
      await tx.note_likes.create({
        data: {
          note_id: BigInt(noteId),
          user_id: BigInt(userId),
          like: 1,
          created_at: now,
          updated_at: now,
        },
      });
    }

    const count = await tx.note_likes.count({
      where: { note_id: BigInt(noteId) },
    });
    /* Keep the stored total honest — it is what the old dashboard reads, and
       the pair of hand-kept increments had already let it drift. */
    await tx.notes.update({
      where: { id: BigInt(noteId) },
      data: { like_count: count },
    });
    return { liked: next, like_count: count };
  });
}

/* --------------------------------- scoping --------------------------------- */

export function teacherByUserId(userId: number) {
  return db.teachers.findFirst({
    where: { user_id: userId, deleted_at: null },
    select: { id: true },
  });
}

/** Kid ids in the rooms a teacher (by teachers.id) is assigned to. */
export async function kidIdsInTeacherRooms(
  teacherId: number,
): Promise<number[]> {
  const roomLinks = await db.room_teachers.findMany({
    where: { user_id: BigInt(teacherId), deleted_at: null },
    select: { room_id: true },
  });
  const roomIds = [
    ...new Set(
      roomLinks.map((r) => r.room_id).filter((r): r is bigint => r != null),
    ),
  ];
  if (roomIds.length === 0) return [];
  const kidLinks = await db.room_kids.findMany({
    where: { room_id: { in: roomIds }, deleted_at: null },
    select: { user_id: true },
  });
  return [
    ...new Set(
      kidLinks.map((k) => Number(k.user_id)).filter((n) => Number.isFinite(n)),
    ),
  ];
}

/** Kid ids a parent is linked to — as first parent or second. */
export async function kidIdsForParent(parentUserId: number): Promise<number[]> {
  /*
   * Both tables, or a parent loses their own child.
   *
   * The first parent of a child is in `kid_parents` and the second in
   * `kid_second_parents`. Reading only the second hid every child whose primary
   * parent is the person asking — their notes and their reports simply came
   * back empty, with no error to explain it.
   */
  const id = BigInt(parentUserId);
  const [primary, secondary] = await Promise.all([
    db.kid_parents.findMany({
      where: { parent_user_id: id, deleted_at: null },
      select: { kid_id: true },
    }),
    db.kid_second_parents.findMany({
      where: { user_id: id, deleted_at: null },
      select: { kid_id: true },
    }),
  ]);
  return [
    ...new Set(
      [...primary, ...secondary]
        .map((r) => Number(r.kid_id))
        .filter((n) => Number.isFinite(n) && n > 0),
    ),
  ];
}

/** kids.user_id (numeric) for a set of kid ids — maps a room/parent kid scope to attendees. */
export async function attendeeUserIdsForKids(
  kidIds: number[],
): Promise<number[]> {
  if (kidIds.length === 0) return [];
  const rows = await db.kids.findMany({
    where: { id: { in: kidIds.map((n) => BigInt(n)) }, user_id: { not: null } },
    select: { user_id: true },
  });
  return rows
    .map((r) => Number(r.user_id))
    .filter((n) => Number.isFinite(n) && n > 0);
}

/** Student attendee options (kids with a linked user account), optionally room-scoped. */
export async function attendeeOptions(
  scopeKidIds?: number[],
): Promise<{ value: string; label: string }[]> {
  const where: Prisma.kidsWhereInput = {
    deleted_at: null,
    status: 1,
    user_id: { not: null },
    ...(scopeKidIds ? { id: { in: scopeKidIds.map((n) => BigInt(n)) } } : {}),
  };
  const rows = await db.kids.findMany({
    where,
    select: { user_id: true, name: true },
    orderBy: { name: "asc" },
  });
  return rows
    .filter((r) => r.user_id && r.user_id.trim() !== "")
    .map((r) => ({ value: r.user_id as string, label: r.name ?? "—" }));
}

/**
 * Every office account for the "written by the office" filter: School Admins,
 * and the legacy Admin (1), who no longer signs in but wrote notes on file.
 */
export async function officeUserIds(): Promise<number[]> {
  const rows = await db.users.findMany({
    where: { role: { in: [1, 5] }, deleted_at: null },
    select: { id: true },
  });
  return rows.map((r) => Number(r.id));
}

/** All SCHOOL_ADMIN (role 5) user ids — recipients of the pending-note FCM (Phase 9). */
export async function schoolAdminUserIds(): Promise<number[]> {
  const rows = await db.users.findMany({
    where: { role: 5, deleted_at: null },
    select: { id: true },
  });
  return rows.map((r) => Number(r.id));
}
