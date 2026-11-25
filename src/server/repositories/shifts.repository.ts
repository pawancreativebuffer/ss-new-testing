import "server-only";

import { db } from "@/server/db";
/**
 * Data access for Shifts — Prisma queries against `shifts` and `teacher_shift_assignments`
 * (CLAUDE.md §6). Two independent state axes (preserve the legacy model):
 *  - `is_active` — Deactivate/Activate (drives the Active/Inactive tabs).
 *  - `deleted_at` — soft delete/restore (`SoftDeletes`); both tabs exclude soft-deleted rows.
 * A shift cannot be deleted while it has shift assignments or referencing attendance.
 */
import type { Prisma } from "@/generated/prisma/client";

import {
  resolveOrderBy,
  skipTake,
  type PageParams,
  type SortParams,
} from "./_shared";

export interface ShiftListFilters {
  search?: string;
  view: "active" | "inactive";
}

function listWhere(filters: ShiftListFilters): Prisma.shiftsWhereInput {
  return {
    deleted_at: null,
    is_active: filters.view === "active",
    ...(filters.search ? { name: { contains: filters.search } } : {}),
  };
}

export async function listShifts(
  filters: ShiftListFilters,
  page: PageParams,
  sort?: SortParams,
) {
  const where = listWhere(filters);
  const orderBy = resolveOrderBy<Prisma.shiftsOrderByWithRelationInput>(
    sort,
    {
      name: (dir) => ({ name: dir }),
      start_time: (dir) => ({ start_time: dir }),
      end_time: (dir) => ({ end_time: dir }),
      shift_hours: (dir) => ({ shift_hours: dir }),
      is_active: (dir) => ({ is_active: dir }),
    },
    { id: "desc" },
  );
  const [rows, total] = await Promise.all([
    db.shifts.findMany({ where, orderBy, ...skipTake(page) }),
    db.shifts.count({ where }),
  ]);
  return { rows, total };
}

/** id + name of every non-deleted shift (legacy `list/all`). */
/**
 * The shifts a person can be put on.
 *
 * Active only. This fills the dropdown on the staff form, and a shift taken out
 * of use is exactly the one nobody should be assigned to — offering it there
 * undid the Deactivate that put it away.
 */
export function listAllShifts(search?: string) {
  return db.shifts.findMany({
    where: {
      deleted_at: null,
      is_active: true,
      ...(search ? { name: { contains: search } } : {}),
    },
    select: { id: true, name: true },
    orderBy: { id: "desc" },
  });
}

/** Active (non-soft-deleted) shift by id — for show/edit/update/deactivate/delete. */
export function findShift(id: number) {
  return db.shifts.findFirst({ where: { id: BigInt(id), deleted_at: null } });
}

/** Any shift by id, including soft-deleted — for restore. */
export function findShiftWithTrashed(id: number) {
  return db.shifts.findUnique({ where: { id: BigInt(id) } });
}

export async function createShift(data: Prisma.shiftsCreateInput) {
  const shift = await db.shifts.create({ data, select: { id: true } });
  return Number(shift.id);
}

export function updateShift(
  id: number,
  data: Prisma.shiftsUncheckedUpdateInput,
) {
  return db.shifts.update({ where: { id: BigInt(id) }, data });
}

/** Soft delete (sets `deleted_at`; `is_active` is left untouched, as in legacy). */
export function softDeleteShift(id: number) {
  return db.shifts.update({
    where: { id: BigInt(id) },
    data: { deleted_at: new Date(), updated_at: new Date() },
  });
}

/** Deactivate = `is_active = false` (does not soft-delete). */
export function deactivateShift(id: number) {
  return db.shifts.update({
    where: { id: BigInt(id) },
    data: { is_active: false, updated_at: new Date() },
  });
}

/** Restore = clear `deleted_at` and re-activate. */
export function restoreShift(id: number) {
  return db.shifts.update({
    where: { id: BigInt(id) },
    data: { deleted_at: null, is_active: true, updated_at: new Date() },
  });
}

export async function hasAssignments(shiftId: number): Promise<boolean> {
  const count = await db.teacher_shift_assignments.count({
    where: { shift_id: BigInt(shiftId), deleted_at: null },
  });
  return count > 0;
}

export async function hasAttendance(shiftId: number): Promise<boolean> {
  const count = await db.attendances.count({
    where: { shift_id: BigInt(shiftId), deleted_at: null },
  });
  return count > 0;
}

/**
 * Teachers whose *current* shift (the latest assignment with `effective_from <= today`)
 * is this shift — the legacy `Teacher::whereHas('currentShift', shift_id == id)`.
 */
export async function currentShiftTeachers(
  shiftId: number,
): Promise<{ id: number; name: string | null; image: string | null }[]> {
  const assignments = await db.teacher_shift_assignments.findMany({
    where: { effective_from: { lte: new Date() }, deleted_at: null },
    select: { teacher_id: true, shift_id: true },
    orderBy: [
      { teacher_id: "asc" },
      { effective_from: "desc" },
      { id: "desc" },
    ],
  });

  // First row per teacher is their latest assignment (rows are ordered desc by date).
  const latestByTeacher = new Map<number, number>();
  for (const a of assignments) {
    const teacherId = Number(a.teacher_id);
    if (!latestByTeacher.has(teacherId)) {
      latestByTeacher.set(teacherId, Number(a.shift_id));
    }
  }

  const teacherIds = [...latestByTeacher.entries()]
    .filter(([, sid]) => sid === shiftId)
    .map(([tid]) => tid);
  if (teacherIds.length === 0) return [];

  const teachers = await db.teachers.findMany({
    where: { id: { in: teacherIds.map((t) => BigInt(t)) }, deleted_at: null },
    select: { id: true, name: true, image: true },
    orderBy: { name: "asc" },
  });
  return teachers.map((t) => ({
    id: Number(t.id),
    name: t.name,
    image: t.image,
  }));
}
