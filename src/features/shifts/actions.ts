"use server";

/**
 * Server actions for the Shifts feature (web UI). Authenticates via the session cookie and
 * enforces the school-portal roles, then delegates to the shifts service. Mirrors the
 * legacy `schoolManagement\ShiftController` (CLAUDE.md §4).
 */
import { revalidatePath } from "next/cache";
import type { ZodError } from "zod";

import { ROUTES } from "@/config/routes";
import { officeUser, staffUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

import {
  shiftFormSchema,
  shiftListQuerySchema,
  shiftUpdateSchema,
} from "./schemas";
import {
  createShift,
  deactivateShift,
  deleteShift,
  getShift,
  listShifts,
  restoreShift,
  updateShiftName,
} from "./services/shifts.service";
import type { ShiftDetail, ShiftListItem } from "./types";

type ActionResult =
  | { ok: true; id?: number }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/** Staff — or a written role with Read on Shifts. */
async function requireSchoolUser(): Promise<AuthUser | null> {
  return staffUser("shifts", "read");
}

/**
 * The shift timetable is written by the office.
 *
 * A shift says when a working day starts and ends, and payroll multiplies pay
 * by the hours a punch falls inside — so renaming, retiring or deleting one
 * moves money. Shifts live under Staff Management in the sidebar and `/shifts`
 * is already office-only in `src/proxy.ts`; only these actions still admitted
 * a teacher. Reading a shift is left where it was: a member of staff is shown
 * the shift they are on.
 */
async function requireOfficeUser(
  /* Deactivating, restoring and deleting is Admin for a written role. */
  needed: AccessLevel = "write",
): Promise<AuthUser | null> {
  /* The office — or a written role with Write on Shifts. */
  return officeUser("shifts", needed);
}

/** What a teacher is told when they reach for the timetable. */
const OFFICE_ONLY = "Only the office can change the shift timetable.";

function fieldErrorsFrom(error: ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (key && !fieldErrors[key]) fieldErrors[key] = issue.message;
  }
  return fieldErrors;
}

export async function listShiftsAction(
  input: unknown,
): Promise<PageResult<ShiftListItem>> {
  const user = await requireSchoolUser();
  if (!user)
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };
  const query = shiftListQuerySchema.parse(input ?? {});
  return listShifts(query);
}

/** Single shift detail (for the View/Edit dialogs). */
export async function getShiftAction(id: number): Promise<ShiftDetail | null> {
  const user = await requireSchoolUser();
  if (!user) return null;
  return getShift(id);
}

/** All matching shifts (no pagination) — for CSV export. */
export async function exportShiftsAction(
  input: unknown,
): Promise<ShiftListItem[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  const base = shiftListQuerySchema.parse(input ?? {});
  const result = await listShifts({ ...base, page: 1, pageSize: 5000 });
  return result.items;
}

export async function createShiftAction(input: unknown): Promise<ActionResult> {
  const user = await requireOfficeUser("admin");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const parsed = shiftFormSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }
  const id = await createShift(parsed.data, user.id);
  revalidatePath(ROUTES.schoolAdmin.shifts);
  return { ok: true, id };
}

export async function updateShiftAction(
  id: number,
  input: unknown,
): Promise<ActionResult> {
  const user = await requireOfficeUser();
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const parsed = shiftUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error),
    };
  }
  const outcome = await updateShiftName(id, parsed.data.name, user.id);
  if (outcome === "not-found")
    return {
      ok: false,
      error: "We could not find that shift. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.shifts);
  revalidatePath(ROUTES.schoolAdmin.shiftDetail(id));
  return { ok: true, id };
}

export async function deactivateShiftAction(id: number): Promise<ActionResult> {
  const user = await requireOfficeUser("admin");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const ok = await deactivateShift(id, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that shift. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.shifts);
  return { ok: true };
}

export async function activateShiftAction(id: number): Promise<ActionResult> {
  const user = await requireOfficeUser("admin");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const ok = await restoreShift(id, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that shift. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.shifts);
  return { ok: true };
}

export async function deleteShiftAction(id: number): Promise<ActionResult> {
  const user = await requireOfficeUser("admin");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const result = await deleteShift(id, user.id);
  if (!result.ok) return { ok: false, error: result.error };
  revalidatePath(ROUTES.schoolAdmin.shifts);
  return { ok: true };
}
