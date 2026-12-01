"use server";

/**
 * Server actions for the Teachers / Staff feature (web UI). Authenticates via the session
 * cookie and enforces the office roles, then delegates to the teachers service.
 * Create/update receive `FormData` (JSON `payload` + optional `image` file).
 */
import { revalidatePath } from "next/cache";

import { ROUTES } from "@/config/routes";
import { fileOrKey } from "@/server/http";
import { officeUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import type { Uploadable } from "@/server/storage";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

import {
  teacherFormSchema,
  teacherListQuerySchema,
  type TeacherFormInput,
} from "./schemas";
import { payFor, paySave } from "./services/pay-access";
import {
  guardsSchoolAdmin,
  mayGiveRole,
  statusToSave,
} from "./services/staff-access.service";
import {
  createTeacher,
  deleteTeacher,
  getTeacher,
  listTeachers,
  setTeacherStatus,
  updateTeacher,
} from "./services/teachers.service";
import type { TeacherDetail, TeacherListItem } from "./types";

type ActionResult =
  | { ok: true; id?: number }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/**
 * Staff records are the office's, the whole file of them.
 *
 * Every action here was behind the school-portal role, which includes a
 * teacher — so any teacher could list the roster with its salaries and home
 * addresses, open a colleague's record, write a new password onto their login,
 * rewrite the phone number the OTP is sent to, and delete them. `/api/staff/*`
 * already refuses all of that (`authorizeAdminApi`, which says why in so many
 * words), and the sidebar has never offered a teacher Staff Management; the
 * portal's own actions were the one surface still agreeing.
 *
 * A teacher's own record is not lost with it: My Profile reads it
 * (`features/settings` → `getProfile`) and Settings is where they change their
 * name, their photo and their own password.
 */
async function requireOfficeUser(
  needed: AccessLevel = "read",
): Promise<AuthUser | null> {
  /* The office — or a written role with `needed` on Staff list: Read to look,
     Write to add and change staff, Admin to remove them. */
  return officeUser("staff", needed);
}

/** What a teacher is told when they reach for a staff record. */
const OFFICE_ONLY = "Only the office can open a staff record.";

/** Full staff detail for the edit modal (fetched on demand from the list). */
export async function getTeacherAction(
  id: number,
): Promise<TeacherDetail | null> {
  const user = await requireOfficeUser();
  if (!user) return null;
  const teacher = await getTeacher(id);
  return teacher ? payFor(user, teacher) : null;
}

export async function listTeachersAction(
  input: unknown,
): Promise<PageResult<TeacherListItem>> {
  const user = await requireOfficeUser();
  if (!user)
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };
  const query = teacherListQuerySchema.parse(input ?? {});
  return listTeachers(query);
}

/** All matching staff (no pagination) — for CSV export. */
export async function exportTeachersAction(
  input: unknown,
): Promise<TeacherListItem[]> {
  const user = await requireOfficeUser();
  if (!user) return [];
  const base = teacherListQuerySchema.parse(input ?? {});
  const result = await listTeachers({ ...base, page: 1, pageSize: 5000 });
  return result.items;
}

export async function createTeacherAction(
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireOfficeUser("admin");
  if (!user) return { ok: false, error: OFFICE_ONLY };

  const parsed = parsePayload(formData);
  if (!parsed.ok) return parsed;
  /* A new member of staff starts on built-in Staff unless the person adding
     them may give roles. */
  if (!(await mayGiveRole(user, null))) parsed.data.access_role_id = undefined;

  const result = await createTeacher(
    await paySave(user, parsed.data),
    user.id,
    await fileFrom(formData),
  );
  if (!result.ok) {
    return {
      ok: false,
      error: result.error,
      ...(result.field
        ? { fieldErrors: { [result.field]: result.error } }
        : {}),
    };
  }
  revalidatePath(ROUTES.schoolAdmin.staff);
  return { ok: true, id: result.id };
}

export async function updateTeacherAction(
  id: number,
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireOfficeUser("write");
  if (!user) return { ok: false, error: OFFICE_ONLY };

  const parsed = parsePayload(formData);
  if (!parsed.ok) return parsed;
  const refusal = await guardsSchoolAdmin(user, id);
  if (refusal) return { ok: false, error: refusal };
  /* The role stays as it is unless the person editing may give roles — and
     nobody gives one to themselves. */
  const target = await getTeacher(id);
  if (
    !(await mayGiveRole(
      user,
      target?.user_id != null ? Number(target.user_id) : null,
    ))
  ) {
    parsed.data.access_role_id = undefined;
  }
  parsed.data.status = await statusToSave(
    user,
    parsed.data.status,
    target?.status,
  );

  const result = await updateTeacher(
    id,
    await paySave(user, parsed.data),
    user.id,
    await fileFrom(formData),
  );
  if (!result.ok) {
    return {
      ok: false,
      error: result.error,
      ...(result.field
        ? { fieldErrors: { [result.field]: result.error } }
        : {}),
    };
  }
  revalidatePath(ROUTES.schoolAdmin.staff);
  revalidatePath(ROUTES.schoolAdmin.staffDetail(id));
  return { ok: true, id: result.id };
}

export async function deleteTeacherAction(id: number): Promise<ActionResult> {
  const user = await requireOfficeUser("admin");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const refusal = await guardsSchoolAdmin(user, id);
  if (refusal) return { ok: false, error: refusal };
  const ok = await deleteTeacher(id, user.id);
  return ok
    ? { ok: true }
    : {
        ok: false,
        error: "We could not find that staff member. It may have been removed.",
      };
}

export async function setTeacherStatusAction(
  id: number,
  status: number,
): Promise<ActionResult> {
  const user = await requireOfficeUser("admin");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const refusal = await guardsSchoolAdmin(user, id);
  if (refusal) return { ok: false, error: refusal };
  const ok = await setTeacherStatus(id, status, user.id);
  return ok
    ? { ok: true }
    : {
        ok: false,
        error: "We could not find that staff member. It may have been removed.",
      };
}

/* -------------------------------------------------------------------------- */

function parsePayload(
  formData: FormData,
):
  | { ok: true; data: TeacherFormInput }
  | { ok: false; error: string; fieldErrors?: Record<string, string> } {
  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("payload") ?? "{}"));
  } catch {
    return {
      ok: false,
      error: "We could not read what was sent. Please try again.",
    };
  }
  const result = teacherFormSchema.safeParse(raw);
  if (!result.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join(".");
      if (key && !fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors,
    };
  }
  return { ok: true, data: result.data };
}

/**
 * The photo from the form — the bytes, or a key for one already uploaded to S3.
 */
async function fileFrom(formData: FormData): Promise<Uploadable | null> {
  return fileOrKey(formData, "image");
}
