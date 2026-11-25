import "server-only";

import { db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";

/**
 * Data access for Payroll — reads teacher attendance punches (`attendances.type = 1`) plus
 * the `shifts`, `teachers`, and active `calendars` rows the salary calculation needs, and
 * the cascade delete of a teacher-day (attendance punches + persisted `salaries`). Mirrors
 * the legacy `PayrollController` queries (CLAUDE.md §4, §8). Attendance is hard-deleted.
 */
import { dateAt } from "./attendance.repository";

export interface TeacherDayFilters {
  teacherId?: number;
  from?: string;
  to?: string;
}

export type TeacherPunch = Awaited<
  ReturnType<typeof listTeacherPunches>
>[number];

/** Teacher attendance punches (type 1) in a date range, ascending — grouped in the service. */
export function listTeacherPunches(filters: TeacherDayFilters) {
  return db.attendances.findMany({
    where: {
      type: 1,
      deleted_at: null,
      ...(filters.teacherId ? { teacher_id: filters.teacherId } : {}),
      ...(filters.from && filters.to
        ? { date: { gte: dateAt(filters.from), lte: dateAt(filters.to) } }
        : filters.from
          ? { date: dateAt(filters.from) }
          : filters.to
            ? { date: dateAt(filters.to) }
            : {}),
    },
    select: {
      id: true,
      teacher_id: true,
      shift_id: true,
      date: true,
      intime: true,
      outtime: true,
      totaltime: true,
      leaveType: true,
      remarks: true,
    },
    orderBy: [{ date: "desc" }, { id: "asc" }],
  });
}

/** All type-1 punches for a single teacher+date (ascending) — payroll detail (legacy `show`). */
export function teacherDayPunches(teacherId: number, date: string) {
  return db.attendances.findMany({
    where: {
      type: 1,
      teacher_id: teacherId,
      date: dateAt(date),
      deleted_at: null,
    },
    orderBy: { id: "asc" },
  });
}

export async function shiftsByIds(shiftIds: number[]): Promise<
  Map<
    number,
    {
      name: string | null;
      start_time: Date | null;
      end_time: Date | null;
      shift_hours: number | null;
    }
  >
> {
  const map = new Map<
    number,
    {
      name: string | null;
      start_time: Date | null;
      end_time: Date | null;
      shift_hours: number | null;
    }
  >();
  if (shiftIds.length === 0) return map;
  const rows = await db.shifts.findMany({
    where: { id: { in: shiftIds.map((s) => BigInt(s)) } },
    select: {
      id: true,
      name: true,
      start_time: true,
      end_time: true,
      shift_hours: true,
    },
  });
  for (const r of rows) {
    map.set(Number(r.id), {
      name: r.name,
      start_time: r.start_time,
      end_time: r.end_time,
      shift_hours: r.shift_hours,
    });
  }
  return map;
}

/**
 * Everyone on the books.
 *
 * Payroll is read as a register: the day has a row per member of staff whether
 * or not they signed in, because "who has not clocked in yet" is exactly what
 * the office opens it for. Only the ids and what pay is worked out from — the
 * rest of the row is built from the day itself.
 */
export async function allTeachers(): Promise<
  {
    id: number;
    name: string | null;
    salary: number | null;
    salary_type: string | null;
  }[]
> {
  const rows = await db.teachers.findMany({
    where: { deleted_at: null },
    select: { id: true, name: true, salary: true, salary_type: true },
    orderBy: { name: "asc" },
  });
  return rows.map((r) => ({
    id: Number(r.id),
    name: r.name ?? null,
    salary: r.salary != null ? Number(r.salary) : null,
    salary_type: r.salary_type ?? null,
  }));
}

export async function teachersByIds(
  teacherIds: number[],
): Promise<
  Map<
    number,
    { name: string | null; salary: number | null; salary_type: string | null }
  >
> {
  const map = new Map<
    number,
    { name: string | null; salary: number | null; salary_type: string | null }
  >();
  if (teacherIds.length === 0) return map;
  const rows = await db.teachers.findMany({
    where: { id: { in: teacherIds.map((t) => BigInt(t)) } },
    select: { id: true, name: true, salary: true, salary_type: true },
  });
  for (const r of rows) {
    map.set(Number(r.id), {
      name: r.name,
      salary: r.salary,
      salary_type: r.salary_type,
    });
  }
  return map;
}

/** Teachers for the payroll filter dropdown (id + name, newest first). */
export async function listTeacherOptions(): Promise<
  { id: number; name: string | null }[]
> {
  const rows = await db.teachers.findMany({
    // Active only: this is the picker for recording a day's attendance, and a
    // member of staff who has been made inactive is not working days.
    where: { deleted_at: null, status: 1 },
    select: { id: true, name: true },
    orderBy: { id: "desc" },
  });
  return rows.map((r) => ({ id: Number(r.id), name: r.name }));
}

/** Find a teacher by linked user (non-admin scoping). */
export function findTeacherByUserId(userId: number) {
  return db.teachers.findFirst({
    where: { user_id: userId, deleted_at: null },
    select: { id: true, name: true, salary: true, salary_type: true },
  });
}

/** Teacher fields needed to create an "Add Payroll" attendance punch (legacy `storeAtteAndPayroll`). */
export function teacherForStore(teacherId: number) {
  return db.teachers.findFirst({
    where: { id: BigInt(teacherId), deleted_at: null },
    select: {
      id: true,
      name: true,
      user_id: true,
      shift_id: true,
      salary: true,
      salary_type: true,
    },
  });
}

/**
 * Marks one punch deleted.
 *
 * Soft, like everything else here: the row stays and simply stops counting
 * towards the day. The day's salary is recomputed by the service afterwards.
 */
export async function softDeleteTeacherPunch(
  id: number,
  actorId: number | null,
): Promise<void> {
  await db.attendances.updateMany({
    where: { id: BigInt(id), type: 1, deleted_at: null },
    data: { deleted_at: new Date(), deleted_by: actorId ?? null },
  });
}

/** Marks a day's salary deleted — used when its last punch goes. */
export async function softDeleteSalaryForDay(
  teacherId: number,
  date: string,
  actorId: number | null,
): Promise<void> {
  await db.salaries.updateMany({
    where: { teacher_id: teacherId, date: dateAt(date), deleted_at: null },
    data: { deleted_at: new Date(), deleted_by: actorId ?? null },
  });
}

/** One teacher punch by id — what an edit is applied to. */
export function findTeacherPunch(id: number) {
  return db.attendances.findFirst({
    where: { id: BigInt(id), type: 1, deleted_at: null },
    select: { id: true, teacher_id: true, date: true, in_file_name: true },
  });
}

/** Apply an edit to one punch. */
export async function updateTeacherAttendance(
  id: number,
  data: Prisma.attendancesUncheckedUpdateInput,
): Promise<void> {
  await db.attendances.update({ where: { id: BigInt(id) }, data });
}

/** Create a single teacher attendance punch (type 1) — the "Add Payroll" write. */
export async function createTeacherAttendance(
  data: Prisma.attendancesUncheckedCreateInput,
): Promise<number> {
  const row = await db.attendances.create({ data, select: { id: true } });
  return Number(row.id);
}

/**
 * Replace the persisted `salaries` row for a teacher-day (legacy delete-then-create in
 * `storeAtteAndPayroll`). Called only when the recomputed day pay is > 0.
 *
 * The row it replaces is marked, not dropped: what the school worked out for a
 * day, and when, is worth keeping even after a recount. The legacy `Salary`
 * model uses SoftDeletes, so the old app stops seeing it the moment it is
 * marked.
 */
export async function replaceSalaryForDay(
  teacherId: number,
  date: string,
  row: {
    userId: number | null;
    net_pay: number;
    over_time_pay: number;
    current_salary: number;
    total_pay_salary: number;
    total_minutes: number;
  },
): Promise<void> {
  const when = dateAt(date);
  await db.salaries.updateMany({
    where: { teacher_id: teacherId, date: when, deleted_at: null },
    data: { deleted_at: new Date() },
  });
  await db.salaries.create({
    data: {
      teacher_id: teacherId,
      date: when,
      userId: row.userId ?? undefined,
      net_pay: row.net_pay,
      over_time_pay: row.over_time_pay,
      current_salary: row.current_salary,
      total_pay_salary: row.total_pay_salary,
      total_minutes: row.total_minutes,
    },
  });
}

/** Latest active calendar's `specialDays` map (legacy `getHolidayCount` source). */
export async function activeCalendarSpecialDays(): Promise<Record<
  string,
  string[]
> | null> {
  const cal = await db.calendars.findFirst({
    where: { status: 1, deleted_at: null },
    orderBy: { id: "desc" },
    select: { data: true },
  });
  if (!cal?.data) return null;
  try {
    const parsed = JSON.parse(cal.data) as {
      specialDays?: Record<string, string[]>;
    };
    return parsed.specialDays ?? null;
  } catch {
    return null;
  }
}

/**
 * Removes a teacher's day: the punches and the pay worked out from them.
 *
 * Both are marked, never erased — payroll is the last place to throw a record
 * away, and every read of either table already filters `deleted_at`.
 */
export async function deleteTeacherDay(
  teacherId: number,
  date: string,
  actorId: number | null,
): Promise<void> {
  const when = dateAt(date);
  const now = new Date();
  await db.$transaction([
    db.attendances.updateMany({
      where: { teacher_id: teacherId, date: when, type: 1, deleted_at: null },
      data: { deleted_at: now, deleted_by: actorId ?? null },
    }),
    db.salaries.updateMany({
      where: { teacher_id: teacherId, date: when, deleted_at: null },
      data: { deleted_at: now, deleted_by: actorId ?? null },
    }),
  ]);
}
