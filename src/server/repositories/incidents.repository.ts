import "server-only";

import { db } from "@/server/db";
/**
 * Data access for Incidents — Prisma queries against `incidents` + `incident_students`
 * (CLAUDE.md §6, PHASE_5_PLAN §5b). Both tables soft-delete. Teacher list scoping
 * (approved incidents whose students sit in the teacher's rooms) is resolved here; the
 * service applies the business rules and audit.
 */
import type { Prisma } from "@/generated/prisma/client";

import {
  resolveOrderBy,
  skipTake,
  type PageParams,
  type SortParams,
} from "./_shared";

export interface IncidentListFilters {
  search?: string;
  /** Restrict to incidents involving any of these student ids (teacher/parent scope). */
  studentIds?: number[];
  /** Restrict by status (legacy teacher list = approved only). */
  status?: number;
  /** Single-student filter (API list `student_id`). */
  studentId?: number;
  /** ISO `yyyy-mm-dd` inclusive bounds on `incident_date` (API list). */
  startDate?: string;
  endDate?: string;
  /**
   * The reports this person filed themselves, whatever their state.
   *
   * Set only for a teacher. It *widens* `studentIds`: a teacher sees approved
   * reports about the children in their rooms, plus everything they wrote —
   * because a report is pending precisely while the office looks at it, and
   * the person who wrote it had no way to tell it had been filed at all.
   */
  mine?: { teacherId: number | null; userId: number };
}

/** Build the WHERE clause shared by the list + count. */
async function buildWhere(
  filters: IncidentListFilters,
): Promise<Prisma.incidentsWhereInput | null> {
  const where: Prisma.incidentsWhereInput = { deleted_at: null };

  if (filters.status !== undefined) where.status = filters.status;
  if (filters.search) where.nature_of_injury = { contains: filters.search };

  if (filters.startDate || filters.endDate) {
    where.incident_date = {
      ...(filters.startDate ? { gte: new Date(filters.startDate) } : {}),
      ...(filters.endDate ? { lte: new Date(filters.endDate) } : {}),
    };
  }

  // Resolve the set of incident ids matching the student scope/filter via the pivot.
  // Multiple scopes (e.g. teacher-room ids + a `student_id` filter) intersect.
  const studentScopes: number[][] = [];
  // With `mine`, the room scope is one half of an OR and is applied below.
  if (filters.studentIds && !filters.mine)
    studentScopes.push(filters.studentIds);
  if (filters.studentId !== undefined) studentScopes.push([filters.studentId]);

  let allowedIds: Set<bigint> | null = null;
  for (const scope of studentScopes) {
    if (scope.length === 0) return null; // empty scope ⇒ no rows
    const ids = await incidentIdsForStudents(scope);
    if (ids.size === 0) return null;
    if (allowedIds === null) {
      allowedIds = ids;
    } else {
      const current: Set<bigint> = allowedIds;
      const intersection = new Set<bigint>();
      for (const value of ids) {
        if (current.has(value)) intersection.add(value);
      }
      allowedIds = intersection;
    }
    if (allowedIds.size === 0) return null;
  }
  if (allowedIds !== null) where.id = { in: [...allowedIds] };

  /*
   * "Approved, about a child in my rooms" OR "mine".
   *
   * Written as an OR rather than as two filters because the two halves
   * disagree on purpose: the room half is approved-only (a teacher must not
   * read the office's unfinished reports about other people's children), and
   * the half a teacher wrote is theirs at every state. Any status the caller
   * asked for still applies on top of both — Pending therefore answers with
   * their own pending reports and nothing else, which is what it says.
   */
  if (filters.mine) {
    const roomIds = filters.studentIds?.length
      ? [...(await incidentIdsForStudents(filters.studentIds))]
      : [];
    const orClauses: Prisma.incidentsWhereInput[] = [
      { created_by: BigInt(filters.mine.userId) },
    ];
    if (filters.mine.teacherId != null)
      orClauses.push({ teacher_id: BigInt(filters.mine.teacherId) });
    if (roomIds.length > 0)
      orClauses.push({ AND: [{ status: 1 }, { id: { in: roomIds } }] });
    where.OR = orClauses;
  }

  return where;
}

/** Incident ids the given children appear on (via the non-deleted pivot). */
async function incidentIdsForStudents(
  studentIds: number[],
): Promise<Set<bigint>> {
  const pivots = await db.incident_students.findMany({
    where: {
      deleted_at: null,
      student_id: { in: studentIds.map((s) => BigInt(s)) },
    },
    select: { incident_id: true },
  });
  return new Set<bigint>(pivots.map((p) => p.incident_id));
}

export async function listIncidents(
  filters: IncidentListFilters,
  page: PageParams,
  sort?: SortParams,
) {
  const where = await buildWhere(filters);
  if (where === null) return { rows: [], total: 0 };

  const orderBy = resolveOrderBy<Prisma.incidentsOrderByWithRelationInput>(
    sort,
    {
      nature_of_injury: (dir) => ({ nature_of_injury: dir }),
      first_aid_administered: (dir) => ({ first_aid_administered: dir }),
      incident_date: (dir) => ({ incident_date: dir }),
      incident_time: (dir) => ({ incident_time: dir }),
      status: (dir) => ({ status: dir }),
    },
    { id: "desc" },
  );
  const [rows, total] = await Promise.all([
    db.incidents.findMany({
      where,
      orderBy,
      ...skipTake(page),
    }),
    db.incidents.count({ where }),
  ]);
  return { rows, total };
}

export function findIncident(id: number) {
  return db.incidents.findFirst({
    where: { id: BigInt(id), deleted_at: null },
  });
}

/** Non-deleted pivot rows (student ids) for one incident. */
export async function studentIdsForIncident(id: number): Promise<number[]> {
  const rows = await db.incident_students.findMany({
    where: { incident_id: BigInt(id), deleted_at: null },
    select: { student_id: true },
    orderBy: { id: "asc" },
  });
  return rows.map((r) => Number(r.student_id));
}

/** Map of incidentId → involved student ids (for list hydration). */
export async function studentIdsForIncidents(
  ids: number[],
): Promise<Map<number, number[]>> {
  const map = new Map<number, number[]>();
  if (ids.length === 0) return map;
  const rows = await db.incident_students.findMany({
    where: {
      incident_id: { in: ids.map((i) => BigInt(i)) },
      deleted_at: null,
    },
    select: { incident_id: true, student_id: true },
    orderBy: { id: "asc" },
  });
  for (const r of rows) {
    const key = Number(r.incident_id);
    const list = map.get(key) ?? [];
    list.push(Number(r.student_id));
    map.set(key, list);
  }
  return map;
}

export async function createIncident(
  data: Prisma.incidentsUncheckedCreateInput,
) {
  const row = await db.incidents.create({ data, select: { id: true } });
  return Number(row.id);
}

export function updateIncident(
  id: number,
  data: Prisma.incidentsUncheckedUpdateInput,
) {
  return db.incidents.update({ where: { id: BigInt(id) }, data });
}

/** Soft-delete the incident and cascade to its pivot rows. */
export async function softDeleteIncident(id: number, actorId: number | null) {
  const now = new Date();
  const by = actorId === null ? null : BigInt(actorId);
  await db.incidents.update({
    where: { id: BigInt(id) },
    data: { deleted_at: now, deleted_by: by },
  });
  await db.incident_students.updateMany({
    where: { incident_id: BigInt(id), deleted_at: null },
    data: { deleted_at: now },
  });
}

/** Replace the pivot for an incident: soft-delete existing rows, insert the new set. */
export async function syncStudents(incidentId: number, studentIds: number[]) {
  await db.incident_students.updateMany({
    where: { incident_id: BigInt(incidentId), deleted_at: null },
    data: { deleted_at: new Date() },
  });
  if (studentIds.length === 0) return;
  await db.incident_students.createMany({
    data: studentIds.map((sid) => ({
      incident_id: BigInt(incidentId),
      student_id: BigInt(sid),
    })),
  });
}

/* ------------------------------- lookups ----------------------------------- */

export async function teacherNames(
  ids: number[],
): Promise<Map<number, string | null>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const rows = await db.teachers.findMany({
    where: { id: { in: unique.map((i) => BigInt(i)) } },
    select: { id: true, name: true },
  });
  return new Map(rows.map((r) => [Number(r.id), r.name]));
}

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

/** Validate that every id exists in `kids` (legacy `exists:kids,id`). */
export async function validKidIds(ids: number[]): Promise<Set<number>> {
  if (ids.length === 0) return new Set();
  const rows = await db.kids.findMany({
    where: { id: { in: ids.map((i) => BigInt(i)) }, deleted_at: null },
    select: { id: true },
  });
  return new Set(rows.map((r) => Number(r.id)));
}

/**
 * Every child on file — a written role's "every student" as a list.
 *
 * Children who have left are included: their reports are still the school's,
 * and the office reads them. Leaving them out hid most of the approved
 * reports from a role meant to reach every student.
 */
export async function allKidIds(): Promise<number[]> {
  const rows = await db.kids.findMany({ select: { id: true } });
  return rows.map((r) => Number(r.id));
}

/** Validate a teacher id exists (legacy `exists:teachers,id`). */
export async function teacherExists(id: number): Promise<boolean> {
  const row = await db.teachers.findFirst({
    where: { id: BigInt(id), deleted_at: null },
    select: { id: true },
  });
  return row != null;
}

/** Resolve a teacher row id from a login user id (web teacher self-attribution). */
export async function teacherIdForUser(userId: number): Promise<number | null> {
  const row = await db.teachers.findFirst({
    where: { user_id: userId, deleted_at: null },
    select: { id: true },
    orderBy: { id: "desc" },
  });
  return row ? Number(row.id) : null;
}

/* ----------------------------- options + scoping --------------------------- */

/** Student options (non-deleted kids) for the multi-select. */
export async function kidOptions(): Promise<
  { value: string; label: string }[]
> {
  const rows = await db.kids.findMany({
    where: { deleted_at: null },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return rows.map((r) => ({ value: String(r.id), label: r.name ?? "—" }));
}

/** Teacher options (non-deleted) for the staff-present picker. */
export async function teacherOptions(): Promise<
  { value: string; label: string }[]
> {
  const rows = await db.teachers.findMany({
    where: { deleted_at: null },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return rows.map((r) => ({ value: String(r.id), label: r.name ?? "—" }));
}

/**
 * Kid ids that belong to the rooms a teacher is assigned to (legacy teacher room-scope:
 * `$teacher_id = Teacher::where('user_id', Auth::id())->value('id')` → `RoomTeachers.user_id =
 * $teacher_id` → room → `room_kids`). Note `room_teachers.user_id` stores the **`teachers.id`**,
 * not the user id, so resolve the teacher record first. Returns `[]` when the teacher has no
 * record or no rooms (caller treats that as "no kids").
 */
export async function kidIdsInTeacherRooms(
  teacherUserId: number,
): Promise<number[]> {
  const teacher = await db.teachers.findFirst({
    where: { user_id: teacherUserId, deleted_at: null },
    select: { id: true },
  });
  if (!teacher) return [];

  const roomLinks = await db.room_teachers.findMany({
    where: { user_id: teacher.id, deleted_at: null },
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
  return [...new Set(kidLinks.map((k) => Number(k.user_id)).filter(Boolean))];
}

/** Kid ids a parent is linked to — as first parent or second (API parent scope). */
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

/** All SCHOOL_ADMIN (role 5) user ids — recipients of the API "New Incident Reported". */
export async function schoolAdminUserIds(): Promise<number[]> {
  const rows = await db.users.findMany({
    where: { role: 5, deleted_at: null },
    select: { id: true },
  });
  return rows.map((r) => Number(r.id));
}
