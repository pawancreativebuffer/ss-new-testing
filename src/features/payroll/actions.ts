"use server";

/**
 * Server actions for the Payroll feature (web UI). Authenticates via the session cookie and
 * enforces the school-portal roles, then delegates to the payroll service. Mirrors the legacy
 * `schoolManagement\PayrollController` (CLAUDE.md §4): list/detail are role-scoped (teachers
 * see only their own days); delete is the office's.
 */
import { revalidatePath } from "next/cache";

import { OFFICE_ROLES, ROLE, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { fileOrKey } from "@/server/http";
import { officeCan } from "@/server/rbac/access";
import { staffUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

import {
  deletePayrollDaySchema,
  deletePayrollPunchSchema,
  payrollDetailQuerySchema,
  payrollListQuerySchema,
  storePayrollSchema,
  updatePayrollSchema,
} from "./schemas";
import {
  deletePayrollDay,
  deletePayrollPunch,
  getPayrollDetail,
  listPayroll,
  listPayrollByStaff,
  listTeacherOptions,
  storePayrollDay,
  updatePayrollDay,
} from "./services/payroll.service";
import type {
  PayrollDetailRow,
  PayrollItem,
  PayrollStaffSummary,
  TeacherOption,
} from "./types";

type ActionResult =
  | { ok: true; id?: number }
  | { ok: false; error: string; field?: string };

const emptyPage = {
  items: [],
  page: 1,
  pageSize: 10,
  total: 0,
  totalPages: 1,
};

/**
 * Staff — or a written role. Every member of staff reads their own pay; whose
 * else they read is the service's question (Read on Payroll).
 */
async function requireSchoolUser(): Promise<AuthUser | null> {
  return staffUser(null);
}

/** Changing pay: the office, or a written role with Write on Payroll. */
async function changesPayroll(
  user: AuthUser,
  /* Deleting is Admin for a written role; changing is Write. */
  needed: AccessLevel = "write",
): Promise<boolean> {
  return (
    OFFICE_ROLES.includes(user.role as Role) ||
    (await officeCan(user, "payroll", needed))
  );
}

export async function listPayrollAction(
  input: unknown,
): Promise<PageResult<PayrollItem>> {
  const user = await requireSchoolUser();
  if (!user) return emptyPage;
  const query = payrollListQuerySchema.parse(input ?? {});
  return listPayroll(query, user);
}

/**
 * One row per member of staff for the whole range.
 *
 * A week listed day by day puts the same name on the screen five times and
 * leaves the adding up to the reader; over a range each person is one row, and
 * their days are opened as a month. The same answer the phone reads.
 */
export async function listPayrollByStaffAction(
  input: unknown,
): Promise<PageResult<PayrollStaffSummary>> {
  const user = await requireSchoolUser();
  if (!user) return emptyPage;
  const query = payrollListQuerySchema.parse(input ?? {});
  return listPayrollByStaff(query, user);
}

export async function exportPayrollAction(
  input: unknown,
): Promise<PayrollItem[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  const base = payrollListQuerySchema.parse(input ?? {});
  const result = await listPayroll({ ...base, page: 1, pageSize: 5000 }, user);
  return result.items;
}

export async function getPayrollDetailAction(
  input: unknown,
): Promise<PayrollDetailRow[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  const parsed = payrollDetailQuerySchema.safeParse(input);
  if (!parsed.success) return [];
  return getPayrollDetail(parsed.data, user);
}

export async function listTeacherOptionsAction(): Promise<TeacherOption[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  /* A written role reads the staff list behind the filter with Read on
     Payroll. */
  if (
    user.role === ROLE.CUSTOM &&
    !(await officeCan(user, "payroll", "read"))
  ) {
    return [];
  }
  return listTeacherOptions();
}

/**
 * Add a teacher-day attendance punch + salary (legacy `storeAtteAndPayroll`). School-Admin
 * only. Posts `FormData`: a JSON `payload` plus the required signature image (`sign`).
 */
export async function storePayrollDayAction(
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireSchoolUser();
  if (!user)
    return {
      ok: false,
      error: "Your session has expired. Please sign in again.",
    };
  if (!(await changesPayroll(user, "admin"))) {
    return { ok: false, error: "Only a School Admin can add payroll." };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("payload") ?? "{}"));
  } catch {
    return {
      ok: false,
      error: "We could not read what was sent. Please try again.",
    };
  }
  const parsed = storePayrollSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      ok: false,
      error: first?.message ?? "Please fix the highlighted fields.",
      field: first?.path[0] ? String(first.path[0]) : undefined,
    };
  }

  const sign = await fileOrKey(formData, "sign");
  if (!sign) {
    return { ok: false, error: "A signature is required.", field: "sign" };
  }

  const res = await storePayrollDay(parsed.data, user.id, sign);
  if (!res.ok) return res;
  revalidatePath(ROUTES.schoolAdmin.payroll);
  return { ok: true, id: res.id };
}

export async function deletePayrollDayAction(
  input: unknown,
): Promise<ActionResult> {
  const user = await requireSchoolUser();
  if (!user)
    return {
      ok: false,
      error: "Your session has expired. Please sign in again.",
    };
  if (!(await changesPayroll(user, "admin"))) {
    return { ok: false, error: "Only a School Admin can delete payroll." };
  }
  const parsed = deletePayrollDaySchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "Please check the details and try again." };

  await deletePayrollDay(parsed.data.teacher_id, parsed.data.date, user.id);
  revalidatePath(ROUTES.schoolAdmin.payroll);
  return { ok: true };
}

/**
 * Update a teacher-day attendance punch (legacy `updateAtteAndPayroll`). Office only.
 */
export async function updatePayrollPunchAction(
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireSchoolUser();
  if (!user)
    return {
      ok: false,
      error: "Your session has expired. Please sign in again.",
    };
  if (!(await changesPayroll(user))) {
    return { ok: false, error: "Only a School Admin can update payroll." };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("payload") ?? "{}"));
  } catch {
    return {
      ok: false,
      error: "We could not read what was sent. Please try again.",
    };
  }
  const parsed = updatePayrollSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      ok: false,
      error: first?.message ?? "Please fix the highlighted fields.",
      field: first?.path[0] ? String(first.path[0]) : undefined,
    };
  }

  /* A correction is a declaration too — the school asks for the signature on
     the way in and on the way out of an edit, so a changed time is never left
     standing on somebody else's signature. */
  const sign = await fileOrKey(formData, "sign");
  if (!sign) {
    return { ok: false, error: "A signature is required.", field: "sign" };
  }

  const res = await updatePayrollDay(parsed.data, user.id, sign);
  if (!res.ok) return res;
  revalidatePath(ROUTES.schoolAdmin.payroll);
  return { ok: true, id: res.id };
}

/**
 * Delete a single punch from a teacher-day (legacy `deleteAttLog`). Office only.
 */
export async function deletePayrollPunchAction(
  input: unknown,
): Promise<ActionResult> {
  const user = await requireSchoolUser();
  if (!user)
    return {
      ok: false,
      error: "Your session has expired. Please sign in again.",
    };
  if (!(await changesPayroll(user, "admin"))) {
    return {
      ok: false,
      error: "Only a School Admin can delete attendance punches.",
    };
  }
  const parsed = deletePayrollPunchSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "Please check the details and try again." };

  const res = await deletePayrollPunch(parsed.data.id, user.id);
  if (!res.ok)
    return {
      ok: false,
      error: "We could not find that record. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.payroll);
  return { ok: true };
}
