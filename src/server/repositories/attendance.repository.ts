import "server-only";

import { ROLE } from "@/config/constants";
import { db } from "@/server/db";
/**
 * Data access for Attendance — Prisma queries against `attendances` (student + teacher rows,
 * discriminated by `type`), plus `kids`/`room_kids`/`rooms`/`teachers` reads for the lists
 * and reports (CLAUDE.md §4, §6). Attendance is soft-deleted — the legacy `Attendances`
 * model uses SoftDeletes and so does this one — so every read filters `deleted_at IS NULL`
 * and a removed punch leaves the lists without leaving the database.
 */
import type { Prisma } from "@/generated/prisma/client";

import {
  resolveOrderBy,
  skipTake,
  type PageParams,
  type SortParams,
} from "./_shared";

/** A `yyyy-MM-dd` string → UTC-midnight Date for a `@db.Date` column. */
export function dateAt(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

export interface KidRosterFilters {
  search?: string;
  /**
   * Restrict the roster to this set of kid ids (legacy non-admin teacher scope, resolved
   * from the teacher's rooms — see `roomKidIdsForTeacherUser`). `undefined` = no restriction
   * (admin / school-admin sees everyone); an empty array = see nobody.
   */
  restrictKidIds?: number[];
  /** Exclude these kid ids (legacy Daily tab drops students already marked absent). */
  excludeKidIds?: number[];
  /** Only active students (`status = 1`) — matches the dashboard's active roster. */
  onlyActive?: boolean;
}

/** Build the `kids.id` filter combining the teacher restriction + Daily-tab exclusions. */
function kidIdFilter(
  filters: KidRosterFilters,
): Prisma.BigIntFilter | undefined {
  const idFilter: Prisma.BigIntFilter = {};
  if (filters.restrictKidIds !== undefined) {
    idFilter.in = filters.restrictKidIds.map((k) => BigInt(k));
  }
  if (filters.excludeKidIds && filters.excludeKidIds.length) {
    idFilter.notIn = filters.excludeKidIds.map((k) => BigInt(k));
  }
  return Object.keys(idFilter).length ? idFilter : undefined;
}

/** Active students (paginated) for the student-attendance list. */
export async function listKidsForAttendance(
  filters: KidRosterFilters,
  page: PageParams,
  sort?: SortParams,
) {
  const idFilter = kidIdFilter(filters);
  const where: Prisma.kidsWhereInput = {
    deleted_at: null,
    ...(idFilter ? { id: idFilter } : {}),
    ...(filters.search ? { name: { contains: filters.search } } : {}),
  };
  const orderBy = resolveOrderBy<Prisma.kidsOrderByWithRelationInput>(
    sort,
    { name: (dir) => ({ name: dir }) },
    { name: "asc" },
  );
  const [rows, total] = await Promise.all([
    db.kids.findMany({
      where,
      select: { id: true, name: true, image: true, attend_days: true },
      orderBy,
      ...skipTake(page),
    }),
    db.kids.count({ where }),
  ]);
  return { rows, total };
}

/** kidId → the weekdays they attend ("1,2,3,4"), `null` for every weekday. */
export async function attendDaysForKids(
  kidIds: number[],
): Promise<Map<number, string | null>> {
  if (kidIds.length === 0) return new Map();
  const rows = await db.kids.findMany({
    where: { id: { in: kidIds.map((id) => BigInt(id)) } },
    select: { id: true, attend_days: true },
  });
  return new Map(rows.map((r) => [Number(r.id), r.attend_days]));
}

/** A student's name and the weekdays they attend. */
export function kidAttendDays(kidId: number) {
  return db.kids.findFirst({
    where: { id: BigInt(kidId), deleted_at: null },
    select: { name: true, attend_days: true },
  });
}

/** All active students matching the roster filters (no pagination) — for reports. */
export function allKidsForAttendance(filters: KidRosterFilters) {
  const idFilter = kidIdFilter(filters);
  return db.kids.findMany({
    where: {
      deleted_at: null,
      ...(filters.onlyActive ? { status: 1 } : {}),
      ...(idFilter ? { id: idFilter } : {}),
      ...(filters.search ? { name: { contains: filters.search } } : {}),
    },
    select: { id: true, name: true, image: true, attend_days: true },
    orderBy: { name: "asc" },
  });
}

/** Map kidId → full/part-time room name (legacy `room_kids` → `rooms`, room_type=1). */
export async function roomNamesForKids(
  kidIds: number[],
): Promise<Map<number, string | null>> {
  const result = new Map<number, string | null>();
  if (kidIds.length === 0) return result;
  const links = await db.room_kids.findMany({
    where: { user_id: { in: kidIds.map((k) => BigInt(k)) }, deleted_at: null },
    select: { user_id: true, room_id: true },
  });
  if (links.length === 0) return result;
  const rooms = await db.rooms.findMany({
    where: {
      id: { in: [...new Set(links.map((l) => Number(l.room_id)))] },
      room_type: 1,
      deleted_at: null,
    },
    select: { id: true, name: true },
  });
  const nameById = new Map(rooms.map((r) => [Number(r.id), r.name]));
  for (const link of links) {
    const name = nameById.get(Number(link.room_id));
    if (name !== undefined) result.set(Number(link.user_id), name);
  }
  return result;
}

/** Student attendance rows (`type = 2`) for the given kids on a date, keyed by kid_id. */
export async function studentAttendanceOnDate(kidIds: number[], date: string) {
  if (kidIds.length === 0) return new Map<number, AttendanceRow>();
  const rows = await db.attendances.findMany({
    where: {
      kid_id: { in: kidIds.map((k) => BigInt(k)) },
      date: dateAt(date),
      type: 2,
      deleted_at: null,
    },
  });
  const map = new Map<number, AttendanceRow>();
  for (const r of rows) if (r.kid_id != null) map.set(Number(r.kid_id), r);
  return map;
}

export type AttendanceRow = Awaited<
  ReturnType<typeof db.attendances.findMany>
>[number];

/** A single student's day attendance (legacy `getStudentAttendance`). */
export function findStudentAttendance(kidId: number, date: string) {
  return db.attendances.findFirst({
    where: {
      kid_id: BigInt(kidId),
      date: dateAt(date),
      type: 2,
      deleted_at: null,
    },
  });
}

/**
 * Runs `work` with nobody else deciding this child's day at the same time.
 *
 * Whether a tap is a drop-off or a pick-up is read from the database and then
 * written back, and two taps arriving together both read "nothing yet" — so a
 * child was dropped off twice, leaving a session open that no pick-up would
 * ever close. A named lock puts them in a queue: the second one waits, then
 * sees what the first did.
 *
 * The lock is held on one connection for the length of a transaction, because
 * that is the only way MySQL keeps it. The work itself runs on whatever
 * connection the pool hands out; it only needs the queue, not the transaction.
 * A wait that never gets its turn gives up rather than holding the parent at
 * the gate — at the worst, the old behaviour.
 */
export async function withKidDayLock<T>(
  kidId: number,
  date: string,
  work: () => Promise<T>,
): Promise<T> {
  const name = `ss_checkin_${kidId}_${date}`;
  return db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT GET_LOCK(${name}, 5) AS ok`;
      try {
        return await work();
      } finally {
        await tx.$queryRaw`SELECT RELEASE_LOCK(${name})`;
      }
    },
    { timeout: 20_000 },
  );
}

/**
 * The session a child is currently inside — dropped off and not yet collected.
 *
 * "No out-time" is not enough on its own. An absence carries no times at all —
 * `markStudentAbsent` and the nightly `mark-absent` job write a type-2 row with
 * neither an in-time nor an out-time — and that row answered this question. So
 * the first Drop of a day the child had been marked absent for was read as a
 * pick-up: the out-time was stamped onto the absence, the parent was told
 * "picked up successfully", and no drop-off was ever recorded. The real
 * collection then found nothing open and, after the cut-off hour, was refused
 * as a late drop-off. An in-time is what makes a row a session.
 */
export function openStudentSession(kidId: number, date: string) {
  return db.attendances.findFirst({
    where: {
      kid_id: BigInt(kidId),
      date: dateAt(date),
      type: 2,
      intime: { not: null },
      outtime: null,
      deleted_at: null,
    },
    orderBy: { id: "desc" },
  });
}

/**
 * The row a press already wrote, if it wrote one.
 *
 * The phone names every press it makes, and the name is stored on the end of
 * the session it wrote — the arrival or the departure. Asking for it again is
 * how a request that has already been answered is recognised as the same one,
 * whatever the clock says.
 */
export async function sessionByRequestId(requestId: string) {
  const [asIn, asOut] = await Promise.all([
    db.attendances.findFirst({
      where: { in_request_id: requestId, deleted_at: null },
      orderBy: { id: "desc" },
    }),
    db.attendances.findFirst({
      where: { out_request_id: requestId, deleted_at: null },
      orderBy: { id: "desc" },
    }),
  ]);
  /* Which end it wrote is the answer it was given: a press that closed a
     session was a pick-up, one that opened it was a drop-off. */
  if (asOut) return { row: asOut, end: "out" as const };
  if (asIn) return { row: asIn, end: "in" as const };
  return null;
}

/**
 * The last session closed for this child today, if any.
 *
 * Asked right after a pick-up to tell a repeated request apart from a fresh
 * morning: without it, the second copy of one press finds no open session and
 * starts the day over — a drop-off for a child who has just gone home.
 */
export function lastClosedStudentSession(kidId: number, date: string) {
  return db.attendances.findFirst({
    where: {
      kid_id: BigInt(kidId),
      date: dateAt(date),
      type: 2,
      outtime: { not: null },
      deleted_at: null,
    },
    orderBy: { id: "desc" },
  });
}

/** All student attendance for a kid over a date range (type 2) — reports/aggregation. */
export function studentAttendanceRange(
  kidIds: number[],
  from: string,
  to: string,
) {
  return db.attendances.findMany({
    where: {
      kid_id: { in: kidIds.map((k) => BigInt(k)) },
      date: { gte: dateAt(from), lte: dateAt(to) },
      type: 2,
      deleted_at: null,
    },
    select: {
      kid_id: true,
      date: true,
      status: true,
      intime: true,
      outtime: true,
    },
  });
}

/** Present student rows on a date (status 1). */
export function presentStudentsOnDate(date: string, kidIds?: number[]) {
  return db.attendances.findMany({
    where: {
      date: dateAt(date),
      type: 2,
      status: 1,
      deleted_at: null,
      ...(kidIds ? { kid_id: { in: kidIds.map((k) => BigInt(k)) } } : {}),
    },
    orderBy: { id: "desc" },
  });
}

/** Absent student rows on a date (status 0 + an explicit `absent_date`). */
export function absentStudentsOnDate(date: string, kidIds?: number[]) {
  return db.attendances.findMany({
    where: {
      date: dateAt(date),
      type: 2,
      status: 0,
      absent_date: { not: null },
      deleted_at: null,
      ...(kidIds ? { kid_id: { in: kidIds.map((k) => BigInt(k)) } } : {}),
    },
    orderBy: { id: "desc" },
  });
}

/**
 * The days each child was marked absent between two dates — the same rule as
 * `absentDaysForKid` (an absent row and no present one), for many at once.
 */
export async function absentDaysForKids(
  kidIds: number[],
  from: string,
  to: string,
): Promise<Map<number, Set<string>>> {
  const out = new Map<number, Set<string>>();
  if (kidIds.length === 0) return out;
  const rows = await db.attendances.findMany({
    where: {
      kid_id: { in: kidIds.map((id) => BigInt(id)) },
      date: { gte: dateAt(from), lte: dateAt(to) },
      type: 2,
      deleted_at: null,
    },
    select: { kid_id: true, date: true, status: true },
  });
  const came = new Set<string>();
  for (const row of rows) {
    if (!row.date || Number.isNaN(row.date.getTime())) continue;
    const key = `${Number(row.kid_id)}|${row.date.toISOString().slice(0, 10)}`;
    if (row.status !== 0) came.add(key);
  }
  for (const row of rows) {
    if (row.status !== 0 || !row.date || Number.isNaN(row.date.getTime()))
      continue;
    const day = row.date.toISOString().slice(0, 10);
    if (came.has(`${Number(row.kid_id)}|${day}`)) continue;
    const kid = Number(row.kid_id);
    out.set(kid, (out.get(kid) ?? new Set()).add(day));
  }
  return out;
}

/** The days, `YYYY-MM-DD`, a child was marked absent between two dates. */
export async function absentDaysForKid(
  kidId: number,
  from: string,
  to: string,
): Promise<string[]> {
  const rows = await db.attendances.findMany({
    where: {
      kid_id: BigInt(kidId),
      date: { gte: dateAt(from), lte: dateAt(to) },
      type: 2,
      deleted_at: null,
    },
    select: { date: true, status: true },
  });
  // A day with any present row is a day the child came in.
  const absent = new Set<string>();
  const came = new Set<string>();
  for (const row of rows) {
    if (!row.date || Number.isNaN(row.date.getTime())) continue;
    const day = row.date.toISOString().slice(0, 10);
    (row.status === 0 ? absent : came).add(day);
  }
  return [...absent].filter((day) => !came.has(day));
}

/* --------------------------------- teacher ---------------------------------- */

/** Teacher attendance rows (`type = 1`), optionally for one teacher / date. */
export async function listTeacherAttendance(
  filters: {
    teacherId?: number;
    date?: string;
    from?: string;
    to?: string;
    search?: string;
  },
  page: PageParams,
  sort?: SortParams,
) {
  /**
   * Searching by name means searching `teachers`, not `attendances`.
   *
   * The two are joined by id only — the name lives on the teacher — so the
   * matching ids are resolved first and the rows narrowed to them. No match is
   * an empty page rather than every row, which is what dropping the filter
   * would quietly do.
   */
  let searchIds: number[] | null = null;
  if (filters.search?.trim()) {
    const matches = await db.teachers.findMany({
      where: { name: { contains: filters.search.trim() } },
      select: { id: true },
    });
    searchIds = matches.map((t) => Number(t.id));
    if (searchIds.length === 0) return { rows: [], total: 0 };
  }

  const where: Prisma.attendancesWhereInput = {
    type: 1,
    deleted_at: null,
    ...(filters.teacherId ? { teacher_id: filters.teacherId } : {}),
    ...(searchIds ? { teacher_id: { in: searchIds } } : {}),
    ...(filters.date ? { date: dateAt(filters.date) } : {}),
    ...(filters.from || filters.to
      ? {
          date: {
            ...(filters.from ? { gte: dateAt(filters.from) } : {}),
            ...(filters.to ? { lte: dateAt(filters.to) } : {}),
          },
        }
      : {}),
  };
  const orderBy = resolveOrderBy<Prisma.attendancesOrderByWithRelationInput>(
    sort,
    {
      date: (dir) => ({ date: dir }),
      intime: (dir) => ({ intime: dir }),
      outtime: (dir) => ({ outtime: dir }),
    },
    { date: "desc" },
  );
  const [rows, total] = await Promise.all([
    db.attendances.findMany({
      where,
      orderBy,
      ...skipTake(page),
    }),
    db.attendances.count({ where }),
  ]);
  return { rows, total };
}

/** Teacher day rows (type 1) for a teacher+date — payroll/QR (ascending by id). */
export function teacherAttendanceForDate(teacherId: number, date: string) {
  return db.attendances.findMany({
    where: {
      teacher_id: teacherId,
      date: dateAt(date),
      type: 1,
      deleted_at: null,
    },
    orderBy: { id: "asc" },
  });
}

/** Open teacher session today (no out-time) — QR check-out detection. */
export function openTeacherSession(teacherId: number, date: string) {
  return db.attendances.findFirst({
    where: {
      teacher_id: teacherId,
      date: dateAt(date),
      type: 1,
      outtime: null,
      deleted_at: null,
    },
    orderBy: { id: "desc" },
  });
}

/**
 * The last session this member of staff closed today, if any.
 *
 * Read right after a check-out so a repeated request can be told apart from a
 * second shift: without it the copy of one press finds nothing open and clocks
 * them back in, leaving the day standing open and the button still offering to
 * check out.
 */
export function lastClosedTeacherSession(teacherId: number, date: string) {
  return db.attendances.findFirst({
    where: {
      teacher_id: teacherId,
      date: dateAt(date),
      type: 1,
      outtime: { not: null },
      deleted_at: null,
    },
    orderBy: { id: "desc" },
  });
}

/* --------------------------------- writes ----------------------------------- */

export async function createAttendance(
  data: Prisma.attendancesUncheckedCreateInput,
) {
  const row = await db.attendances.create({ data, select: { id: true } });
  return Number(row.id);
}

export function updateAttendance(
  id: number,
  data: Prisma.attendancesUncheckedUpdateInput,
) {
  return db.attendances.update({ where: { id: BigInt(id) }, data });
}

export function findAttendance(id: number) {
  return db.attendances.findUnique({ where: { id: BigInt(id) } });
}

/**
 * Marks an attendance record deleted.
 *
 * Never erased: an hour that was recorded is a thing the school can be asked
 * about, and every read here already filters `deleted_at`, so a deleted punch
 * leaves the lists without leaving the database. The legacy `Attendances` model
 * uses SoftDeletes, so the old app hides it too.
 */
export function deleteAttendance(id: number, actorId: number | null) {
  return db.attendances.update({
    where: { id: BigInt(id) },
    data: { deleted_at: new Date(), deleted_by: actorId },
  });
}

export async function createQuestionAnswers(
  rows: Prisma.attendance_quetions_answersUncheckedCreateInput[],
) {
  if (rows.length === 0) return;
  await db.attendance_quetions_answers.createMany({ data: rows });
}

/* ------------------------------ teacher lookups ----------------------------- */

export function findTeacherByUserId(userId: number) {
  return db.teachers.findFirst({
    where: { user_id: userId, deleted_at: null },
    select: {
      id: true,
      name: true,
      user_id: true,
      shift_id: true,
      joining_date: true,
      work_days: true,
    },
  });
}

/**
 * Kid ids a non-admin teacher may see: students in the rooms the teacher is assigned to
 * teach — the legacy `KidsController::index` scope (`room_teachers` → `room_kids`, both
 * soft-delete aware). Returns an empty array when the user is not a teacher or teaches no
 * rooms (→ empty result set). Callers treat `undefined` as "no restriction" (admins).
 */
export async function roomKidIdsForTeacherUser(
  userId: number,
): Promise<number[]> {
  const teacher = await db.teachers.findFirst({
    where: { user_id: userId, deleted_at: null },
    select: { id: true },
  });
  if (!teacher) return [];

  const roomLinks = await db.room_teachers.findMany({
    where: { user_id: teacher.id, deleted_at: null },
    select: { room_id: true },
  });
  const roomIds = [
    ...new Set(
      roomLinks
        .map((r) => (r.room_id == null ? null : Number(r.room_id)))
        .filter((n): n is number => n != null),
    ),
  ];
  if (roomIds.length === 0) return [];

  const kidLinks = await db.room_kids.findMany({
    where: {
      room_id: { in: roomIds.map((r) => BigInt(r)) },
      deleted_at: null,
    },
    select: { user_id: true },
  });
  return [
    ...new Set(
      kidLinks
        .map((k) => (k.user_id == null ? null : Number(k.user_id)))
        .filter((n): n is number => n != null),
    ),
  ];
}

/**
 * Every staff session in a span, trimmed to what a chart needs.
 *
 * Counting distinct people per day is not something Prisma's `groupBy` will do
 * in one query, and a span is at most a few hundred rows, so the rows come back
 * bare and the counting happens in the service.
 */
export async function teacherAttendanceInRange(from: string, to: string) {
  return db.attendances.findMany({
    where: {
      type: 1,
      deleted_at: null,
      date: { gte: dateAt(from), lte: dateAt(to) },
    },
    select: { date: true, teacher_id: true },
  });
}

/**
 * Every staff session on one day, or across a span — in the order they happened.
 *
 * Not a page of rows: a day is the unit here, and a member of staff signs in and
 * out as often as the day asks for it, so the caller needs all of a day's
 * sessions together to say anything true about it.
 */
export async function teacherSessions(filters: {
  teacherId?: number;
  date?: string;
  from?: string;
  to?: string;
  teacherIds?: number[];
}) {
  return db.attendances.findMany({
    where: {
      type: 1,
      deleted_at: null,
      ...(filters.teacherId ? { teacher_id: filters.teacherId } : {}),
      ...(filters.teacherIds ? { teacher_id: { in: filters.teacherIds } } : {}),
      ...(filters.date ? { date: dateAt(filters.date) } : {}),
      ...(filters.from || filters.to
        ? {
            date: {
              ...(filters.from ? { gte: dateAt(filters.from) } : {}),
              ...(filters.to ? { lte: dateAt(filters.to) } : {}),
            },
          }
        : {}),
    },
    orderBy: [{ date: "asc" }, { intime: "asc" }, { id: "asc" }],
  });
}

/** The staff on the books — everyone a day could be expected of. */
export async function activeTeachers(search?: string) {
  return db.teachers.findMany({
    where: {
      deleted_at: null,
      ...(search?.trim() ? { name: { contains: search.trim() } } : {}),
    },
    select: {
      id: true,
      name: true,
      image: true,
      designation: true,
      work_days: true,
    },
    orderBy: { name: "asc" },
  });
}

/** The working days of everybody on the books — "1,3,5", or null for every weekday. */
export async function activeTeacherWorkDays(): Promise<(string | null)[]> {
  const rows = await db.teachers.findMany({
    where: { deleted_at: null },
    select: { work_days: true },
  });
  return rows.map((r) => r.work_days);
}

export async function teacherNames(
  teacherIds: number[],
): Promise<Map<number, { name: string | null; image: string | null }>> {
  const result = new Map<
    number,
    { name: string | null; image: string | null }
  >();
  if (teacherIds.length === 0) return result;
  const rows = await db.teachers.findMany({
    where: { id: { in: teacherIds.map((t) => BigInt(t)) } },
    select: { id: true, name: true, image: true },
  });
  for (const r of rows)
    result.set(Number(r.id), { name: r.name, image: r.image });
  return result;
}

/**
 * Parent ke bachche (`kid_parents` pivot).
 *
 * The legacy app takes the parent relationship from this table; the kid's own
 * row is in `kids`. Joining both lets us return the name and photo from here.
 */
/**
 * The roles a parent link is allowed to belong to.
 *
 * `kid_parents` is written by the legacy portal and holds rows that point at Kid
 * accounts — in this database four Kid accounts are listed as "parents" of two
 * children, so any of them logging in was handed another family's children. The
 * table alone cannot be trusted; the account behind the link has to be someone
 * who can actually be a parent.
 *
 * Teachers and admins are included on purpose: a member of staff can have a
 * child in the school, and they are still that child's parent. Only the roles
 * that never can be — Kid, Frontend User, Fundraising — are shut out.
 */
const PARENT_CAPABLE_ROLES: readonly number[] = [
  ROLE.SCHOOL_ADMIN,
  ROLE.TEACHER,
  ROLE.PARENT,
];

/** Can this account hold a parent link at all? */
export async function canBeParent(userId: number): Promise<boolean> {
  const user = await db.users.findFirst({
    where: { id: BigInt(userId), deleted_at: null },
    select: { role: true },
  });
  return user ? PARENT_CAPABLE_ROLES.includes(Number(user.role)) : false;
}

export async function kidsForParent(parentUserId: number) {
  // A Kid account linked in `kid_parents` is legacy junk, never a parent.
  if (!(await canBeParent(parentUserId))) return [];

  /**
   * Both tables have to be read.
   *
   * The first parent is in `kid_parents` and the second in `kid_second_parents`.
   * Reading only the first hides a second parent's own child from them — no
   * chat, no attendance. The failure is silent: no error, just an empty list.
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

  const kidIds = [
    ...new Set([...primary, ...secondary].map((l) => String(l.kid_id))),
  ].map((v) => BigInt(v));
  if (kidIds.length === 0) return [];

  return db.kids.findMany({
    where: { id: { in: kidIds }, deleted_at: null },
    select: {
      id: true,
      user_id: true,
      name: true,
      image: true,
      attend_days: true,
    },
    orderBy: { name: "asc" },
  });
}

/** A child's own name — for an answer that says who it was about. */
export async function kidName(kidId: number): Promise<string | null> {
  const kid = await db.kids.findFirst({
    where: { id: BigInt(kidId) },
    select: { name: true },
  });
  return kid?.name ?? null;
}

/**
 * Is this user a parent of this child? The guard before a drop-off or pick-up.
 *
 * Both tables are read, for the same reason `kidsForParent` reads both: a second
 * parent is in `kid_second_parents`, and checking only the first table meant
 * they could see their child on the screen but were refused when they tried to
 * drop them off.
 *
 * The role is checked too, so a Kid account that legacy data lists as a
 * "parent" cannot record attendance for another family's child.
 */
export async function isParentOfKid(
  parentUserId: number,
  kidId: number,
): Promise<boolean> {
  if (!(await canBeParent(parentUserId))) return false;

  const id = BigInt(parentUserId);
  const kid = BigInt(kidId);
  const [primary, secondary] = await Promise.all([
    db.kid_parents.findFirst({
      where: { parent_user_id: id, kid_id: kid, deleted_at: null },
      select: { id: true },
    }),
    db.kid_second_parents.findFirst({
      where: { user_id: id, kid_id: kid, deleted_at: null },
      select: { id: true },
    }),
  ]);
  return primary !== null || secondary !== null;
}

/**
 * User ids of the teachers in a child's room — drop-off and pick-up
 * notifications go to them, as in the legacy `storeStudentAttandance`.
 */
export async function roomTeacherUserIdsForKid(
  kidId: number,
): Promise<number[]> {
  const roomLink = await db.room_kids.findFirst({
    where: { user_id: BigInt(kidId), room_id: { not: null }, deleted_at: null },
    select: { room_id: true },
  });
  if (!roomLink?.room_id) return [];

  const teacherLinks = await db.room_teachers.findMany({
    where: { room_id: roomLink.room_id, deleted_at: null, role: { not: 5 } },
    select: { user_id: true },
  });
  const teacherIds = teacherLinks
    .map((t) => t.user_id)
    .filter((id): id is bigint => id != null);
  if (teacherIds.length === 0) return [];

  const teachers = await db.teachers.findMany({
    where: { id: { in: teacherIds } },
    select: { user_id: true },
  });
  return [
    ...new Set(
      teachers
        .map((t) => (t.user_id != null ? Number(t.user_id) : null))
        .filter((id): id is number => id != null),
    ),
  ];
}

/** The room's name, to show a parent alongside their child. */
export async function roomNameForKid(kidId: number): Promise<string | null> {
  const link = await db.room_kids.findFirst({
    where: { user_id: BigInt(kidId), room_id: { not: null }, deleted_at: null },
    select: { room_id: true },
  });
  if (!link?.room_id) return null;
  const room = await db.rooms.findFirst({
    // `room_kids.room_id` is a BigInt but `rooms.id` is an Int, hence the cast.
    where: { id: Number(link.room_id) },
    select: { name: true },
  });
  return room?.name ?? null;
}

/**
 * The id and name of a kid's full-time room.
 *
 * `roomNamesForKids` returns only names; the chat list also needs the id
 * because a teacher's filter chips key off room ids. `room_type: 1` means a
 * full-time room — the messages module never deals with part-time rooms (the
 * same rule as the legacy app).
 */
export async function roomsForKids(
  kidIds: number[],
): Promise<Map<number, { room_id: number; room_name: string }>> {
  const result = new Map<number, { room_id: number; room_name: string }>();
  if (kidIds.length === 0) return result;

  const links = await db.room_kids.findMany({
    where: { user_id: { in: kidIds.map((k) => BigInt(k)) }, deleted_at: null },
    select: { user_id: true, room_id: true },
  });
  if (links.length === 0) return result;

  const rooms = await db.rooms.findMany({
    where: {
      id: { in: [...new Set(links.map((l) => Number(l.room_id)))] },
      room_type: 1,
      deleted_at: null,
    },
    select: { id: true, name: true },
  });
  const byId = new Map(rooms.map((r) => [Number(r.id), r.name]));

  for (const link of links) {
    const roomId = Number(link.room_id);
    const name = byId.get(roomId);
    if (name !== undefined) {
      result.set(Number(link.user_id), { room_id: roomId, room_name: name });
    }
  }
  return result;
}

/**
 * Har parent ke bachchon ke room ke naam.
 *
 * A parent can have more than one child, and those children can be in different
 * rooms — so the answer is a list of names per user, not a single name. One
 * query covers every parent, so the participants list does not call per name.
 */
export async function roomNamesForParents(
  parentUserIds: number[],
): Promise<Map<number, string[]>> {
  const result = new Map<number, string[]>();
  if (parentUserIds.length === 0) return result;

  const ids = parentUserIds.map((n) => BigInt(n));
  // Both tables have to be read: the first parent is in `kid_parents` and the
  // second in `kid_second_parents`. Reading only one silently drops the room for
  // half the parents.
  const [primary, secondary] = await Promise.all([
    db.kid_parents.findMany({
      where: { parent_user_id: { in: ids }, deleted_at: null },
      select: { parent_user_id: true, kid_id: true },
    }),
    db.kid_second_parents.findMany({
      where: { user_id: { in: ids }, deleted_at: null },
      select: { user_id: true, kid_id: true },
    }),
  ]);

  const links = [
    ...primary.map((l) => ({
      parent_user_id: l.parent_user_id,
      kid_id: l.kid_id,
    })),
    ...secondary.map((l) => ({
      parent_user_id: l.user_id,
      kid_id: l.kid_id,
    })),
  ];
  if (links.length === 0) return result;

  const kidIds = [...new Set(links.map((l) => Number(l.kid_id)))];
  const roomByKid = await roomsForKids(kidIds);

  for (const link of links) {
    const room = roomByKid.get(Number(link.kid_id));
    if (!room) continue;
    const userId = Number(link.parent_user_id);
    const names = result.get(userId) ?? [];
    if (!names.includes(room.room_name)) names.push(room.room_name);
    result.set(userId, names);
  }
  return result;
}
