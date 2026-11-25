import "server-only";

/**
 * Shifts business logic — maps rows to DTOs (12-hour times, current-shift teachers) and
 * orchestrates create/update/deactivate/restore/delete with the audit log. Reproduces the
 * legacy `ShiftController` (web + API, CLAUDE.md §4):
 *  - create derives nothing it isn't given; `is_active` defaults to true;
 *  - update only persists a changed `name` (otherwise "Nothing to update");
 *  - delete is blocked while assignments or referencing attendance exist;
 *  - deactivate toggles `is_active`; restore clears the soft-delete and re-activates.
 */
import { formatDate, uploadUrl } from "@/lib/format";
import { formatTimeOfDay, parseTimeOfDay } from "@/lib/time";
import { logActivity } from "@/server/audit";
import { auditDiff } from "@/server/audit/diff";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as repo from "@/server/repositories/shifts.repository";

import type { ShiftFormInput, ShiftListQuery } from "../schemas";
import type { ShiftDetail, ShiftListItem } from "../types";

export type UpdateOutcome = "not-found" | "unchanged" | "updated";
export type DeleteResult = { ok: true } | { ok: false; error: string };

type ShiftRow = NonNullable<Awaited<ReturnType<typeof repo.findShift>>>;

function mapListItem(row: ShiftRow): ShiftListItem {
  return {
    id: Number(row.id),
    name: row.name,
    start_time: formatTimeOfDay(row.start_time),
    end_time: formatTimeOfDay(row.end_time),
    shift_hours: row.shift_hours,
    is_active: row.is_active,
  };
}

/* ----------------------------------- reads ----------------------------------- */

export async function listShifts(
  query: ShiftListQuery,
): Promise<PageResult<ShiftListItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const { rows, total } = await repo.listShifts(
    { search: query.search, view: query.view },
    page,
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );
  return pageResult(rows.map(mapListItem), total, page);
}

/** id + name list for dropdowns (legacy `list/all`). */
export async function listAllShifts(
  search?: string,
): Promise<{ id: number; name: string | null }[]> {
  const rows = await repo.listAllShifts(search);
  return rows.map((r) => ({ id: Number(r.id), name: r.name }));
}

export async function getShift(id: number): Promise<ShiftDetail | null> {
  const shift = await repo.findShift(id);
  if (!shift) return null;

  const teachers = await repo.currentShiftTeachers(id);
  return {
    id: Number(shift.id),
    name: shift.name,
    start_time: formatTimeOfDay(shift.start_time),
    end_time: formatTimeOfDay(shift.end_time),
    shift_hours: shift.shift_hours,
    is_active: shift.is_active,
    is_deleted: shift.deleted_at != null,
    created_on: shift.created_at ? formatDate(shift.created_at) : null,
    teachers: teachers.map((t) => ({
      id: t.id,
      name: t.name,
      image_url: uploadUrl(t.image),
    })),
  };
}

/* ----------------------------------- writes ---------------------------------- */

export async function createShift(
  input: ShiftFormInput,
  actorId: number | null,
): Promise<number> {
  const now = new Date();
  const id = await repo.createShift({
    name: input.name.trim(),
    // `start_time`/`end_time` are `@db.Time` columns — store as a 1970-01-01 UTC Date.
    start_time: parseTimeOfDay(input.start_time) as Date,
    end_time: parseTimeOfDay(input.end_time) as Date,
    shift_hours: input.shift_hours,
    is_active: true,
    created_at: now,
    updated_at: now,
  });
  await logActivity({
    actorId,
    model: "Shift",
    modelId: id,
    action: "created",
    changes: { name: input.name },
  });
  return id;
}

/** Legacy update persists only a changed `name`. */
export async function updateShiftName(
  id: number,
  name: string,
  actorId: number | null,
): Promise<UpdateOutcome> {
  const existing = await repo.findShift(id);
  if (!existing) return "not-found";
  if ((existing.name ?? "") === name.trim()) return "unchanged";

  await repo.updateShift(id, { name: name.trim(), updated_at: new Date() });
  await logActivity({
    actorId,
    model: "Shift",
    modelId: id,
    action: "updated",
    changes: {
      fields: auditDiff({ name: existing.name }, { name: name.trim() }),
    },
  });
  return "updated";
}

export async function deactivateShift(
  id: number,
  actorId: number | null,
): Promise<boolean> {
  const existing = await repo.findShift(id);
  if (!existing) return false;
  await repo.deactivateShift(id);
  await logActivity({
    actorId,
    model: "Shift",
    modelId: id,
    action: "updated",
    changes: {
      fields: [
        { field: "status", label: "Status", from: "Active", to: "Inactive" },
      ],
    },
  });
  return true;
}

export async function restoreShift(
  id: number,
  actorId: number | null,
): Promise<boolean> {
  const existing = await repo.findShiftWithTrashed(id);
  if (!existing) return false;
  await repo.restoreShift(id);
  await logActivity({
    actorId,
    model: "Shift",
    modelId: id,
    action: "restored",
  });
  return true;
}

/** Soft delete, blocked while assignments or referencing attendance exist (legacy guard). */
export async function deleteShift(
  id: number,
  actorId: number | null,
): Promise<DeleteResult> {
  const existing = await repo.findShift(id);
  if (!existing)
    return {
      ok: false,
      error: "We could not find that shift. It may have been removed.",
    };

  if (await repo.hasAssignments(id)) {
    return {
      ok: false,
      error: "This shift cannot be removed while staff are assigned to it.",
    };
  }
  if (await repo.hasAttendance(id)) {
    return {
      ok: false,
      error:
        "This shift cannot be removed: attendance has already been recorded against it.",
    };
  }

  await repo.softDeleteShift(id);
  await logActivity({
    actorId,
    model: "Shift",
    modelId: id,
    action: "deleted",
  });
  return { ok: true };
}
