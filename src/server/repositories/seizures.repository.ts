import "server-only";

/**
 * Data access for Track Seizures — Prisma queries against `track_seizures`
 * (CLAUDE.md §4, Phase 5c). The legacy `track_seizures` table carries no DB-level FK to
 * `kids`/`users`, so the `kid`/`user` "eager" relations are joined in code (the repo
 * returns the raw rows; the service hydrates names). Soft-delete via `deleted_at`.
 */
import { db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";

import { skipTake, type PageParams } from "./_shared";

export interface SeizureListFilters {
  search?: string;
}

/** Paginated seizure list ordered by id DESC, eager-loading kid + user names in code. */
export async function listSeizures(
  filters: SeizureListFilters,
  page: PageParams,
) {
  const where: Prisma.track_seizuresWhereInput = { deleted_at: null };
  // Legacy `list` does not filter by search (param read but unused) — keep parity but
  // support an optional kid-name search by resolving matching kid ids first.
  if (filters.search) {
    const kids = await db.kids.findMany({
      where: { name: { contains: filters.search }, deleted_at: null },
      select: { id: true },
    });
    const ids = kids.map((k) => k.id);
    if (ids.length === 0) return { rows: [], total: 0 };
    where.kid_id = { in: ids };
  }

  const [rows, total] = await Promise.all([
    db.track_seizures.findMany({
      where,
      orderBy: { id: "desc" },
      ...skipTake(page),
    }),
    db.track_seizures.count({ where }),
  ]);
  return { rows, total };
}

export function findSeizure(id: number) {
  return db.track_seizures.findFirst({
    where: { id: BigInt(id), deleted_at: null },
  });
}

/** All (non-deleted) seizures for a kid, ordered DESC (legacy `studentLogs`). */
export function seizuresByKid(kidId: number) {
  return db.track_seizures.findMany({
    where: { kid_id: BigInt(kidId), deleted_at: null },
    orderBy: { id: "desc" },
  });
}

export async function createSeizure(
  data: Prisma.track_seizuresUncheckedCreateInput,
) {
  const row = await db.track_seizures.create({ data, select: { id: true } });
  return Number(row.id);
}

export function updateSeizure(
  id: number,
  data: Prisma.track_seizuresUncheckedUpdateInput,
) {
  return db.track_seizures.update({ where: { id: BigInt(id) }, data });
}

/** Soft-delete a seizure log. */
export function softDeleteSeizure(id: number, actorId: number | null) {
  return db.track_seizures.update({
    where: { id: BigInt(id) },
    data: {
      deleted_at: new Date(),
      updated_by: actorId === null ? null : BigInt(actorId),
    },
  });
}

/* ----------------------------- name hydration ---------------------------- */

export async function kidNames(
  ids: number[],
): Promise<Map<number, string | null>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const rows = await db.kids.findMany({
    where: { id: { in: unique.map((i) => BigInt(i)) } },
    select: { id: true, name: true },
  });
  return new Map(rows.map((r) => [Number(r.id), r.name]));
}

export async function userNames(
  ids: number[],
): Promise<Map<number, string | null>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const rows = await db.users.findMany({
    where: { id: { in: unique.map((i) => BigInt(i)) } },
    select: { id: true, name: true },
  });
  return new Map(rows.map((r) => [Number(r.id), r.name]));
}

/* ----------------------------- student list ------------------------------ */

export interface SeizureStudentFilters {
  search?: string;
  /** When set, restrict to kids assigned to these room ids (teacher scope). */
  roomIds?: number[];
}

/**
 * Paginated kid list for the seizure student picker, ordered by LAST NAME ascending
 * (legacy `orderByRaw('SUBSTRING_INDEX(kids.name, " ", -1) asc')`). When `roomIds` is set
 * (TEACHER scope), only kids assigned (via `room_kids`) to those rooms are returned.
 */
export async function listSeizureStudents(
  filters: SeizureStudentFilters,
  page: PageParams,
) {
  const offset = (page.page - 1) * page.pageSize;

  // Teacher room-scope: resolve the allowed kid ids first (legacy join on room_kids).
  let kidIdScope: bigint[] | null = null;
  if (filters.roomIds) {
    if (filters.roomIds.length === 0) return { rows: [], total: 0 };
    const links = await db.room_kids.findMany({
      where: {
        room_id: { in: filters.roomIds.map((r) => BigInt(r)) },
        deleted_at: null,
      },
      select: { user_id: true },
    });
    kidIdScope = [
      ...new Set(
        links.map((l) => l.user_id).filter((v): v is bigint => v != null),
      ),
    ];
    if (kidIdScope.length === 0) return { rows: [], total: 0 };
  }

  const where: Prisma.kidsWhereInput = { deleted_at: null };
  if (kidIdScope) where.id = { in: kidIdScope };
  if (filters.search) where.name = { contains: filters.search };

  const total = await db.kids.count({ where });
  if (total === 0) return { rows: [], total };

  // Prisma can't express SUBSTRING_INDEX ordering, so fetch matching ids then sort in JS.
  const all = await db.kids.findMany({
    where,
    select: { id: true, name: true, image: true, admission_number: true },
  });
  const lastName = (n: string | null) => {
    const t = (n ?? "").trim();
    const parts = t.split(/\s+/);
    return (parts[parts.length - 1] ?? "").toLowerCase();
  };
  all.sort((a, b) => {
    const la = lastName(a.name);
    const lb = lastName(b.name);
    if (la !== lb) return la < lb ? -1 : 1;
    return (a.name ?? "").localeCompare(b.name ?? "");
  });
  const rows = all.slice(offset, offset + page.pageSize);
  return { rows, total };
}

/** Room ids a teacher (by teachers.id) is currently assigned to (legacy RoomTeachers). */
export async function teacherRoomIds(teacherId: number): Promise<number[]> {
  const links = await db.room_teachers.findMany({
    where: { user_id: BigInt(teacherId), deleted_at: null },
    select: { room_id: true },
  });
  return [...new Set(links.map((l) => Number(l.room_id)).filter(Boolean))];
}

/** Resolve the `teachers` row for a given auth user id (legacy `Teacher::where('user_id')`). */
export async function teacherByUserId(userId: number) {
  return db.teachers.findFirst({
    where: { user_id: userId, deleted_at: null },
    select: { id: true },
  });
}

/** All (non-deleted) kids as `{ value, label }` options for the seizure-form dropdown. */
export async function studentOptions() {
  const rows = await db.kids.findMany({
    where: { deleted_at: null },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return rows.map((k) => ({ value: String(k.id), label: k.name ?? "—" }));
}

/** A single kid's display name (for the logs page header). */
export async function kidName(kidId: number): Promise<string | null> {
  const row = await db.kids.findFirst({
    where: { id: BigInt(kidId), deleted_at: null },
    select: { name: true },
  });
  return row?.name ?? null;
}
