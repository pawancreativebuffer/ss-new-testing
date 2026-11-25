"use server";

/**
 * Server actions for the Medical & Seizures feature (web UI). Authenticates via the session
 * cookie + school-portal roles, then delegates to the services. Mirrors the Rooms actions
 * pattern (auth gate → parse → service → revalidate).
 */
import { revalidatePath } from "next/cache";

import { ROUTES } from "@/config/routes";
import { canReadKid } from "@/server/auth/kid-access";
import { staffUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import { resolveTeacherKidScope } from "@/server/scope";
import type { AccessLevel } from "@/features/roles/modules";
import { studentListQuerySchema } from "@/features/students/schemas";
import { listStudents } from "@/features/students/services/students.service";
import type { AuthUser } from "@/types";

import {
  medicineAdminSchema,
  seizureSchema,
  type SeizureInput,
} from "./schemas";
import { assignMedicineAdmin as assignMedicineAdminSvc } from "./services/medical.service";
import {
  createSeizure,
  deleteSeizure,
  getSeizure,
  seizuresByStudent,
  updateSeizure,
} from "./services/seizures.service";
import type {
  MedicineAdminResult,
  SeizureItem,
  SeizureStudentRow,
} from "./types";

type ActionResult =
  | { ok: true; id?: number }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/** Staff — or a written role with `needed` on `module` (Seizures to read). */
async function requireSchoolUser(
  module = "seizures",
  needed: AccessLevel = "read",
): Promise<AuthUser | null> {
  return staffUser(module, needed);
}

/**
 * What a refusal says when the child is not this person's to read.
 *
 * A seizure log is the child's record, so every one of these actions asks the
 * same question the API side asks — the office reads the school, a teacher the
 * children of their own rooms. Being in the portal was the whole test here,
 * which let any teacher read, write, edit and delete the school's seizure
 * history from the browser exactly as the API let them.
 */
const NOT_THEIR_STUDENT =
  "This student's records are open to their family and their own teachers only.";

function parse(
  input: unknown,
):
  | { ok: true; data: SeizureInput }
  | { ok: false; error: string; fieldErrors?: Record<string, string> } {
  const result = seizureSchema.safeParse(input);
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
 * The roster this page picks a child from.
 *
 * The app opens it with the school's own student list (`POST /api/students`),
 * so the web asks the same service: same rows, same order, same teacher scope,
 * and the same Diagnosis / Gender / Status filters behind it. It used to run a
 * query of its own, which sorted differently and answered a different count.
 */
export async function listSeizureStudentsAction(
  input: unknown,
): Promise<PageResult<SeizureStudentRow>> {
  const user = await requireSchoolUser();
  if (!user)
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };

  const query = studentListQuerySchema.parse(input ?? {});
  const page = await listStudents(
    query,
    await resolveTeacherKidScope(user, "seizures"),
  );
  return {
    ...page,
    items: page.items.map((s) => ({
      id: s.id,
      name: s.name,
      image: s.image,
      room_name: s.room_name,
      admission_number: s.admission_number,
    })),
  };
}

export async function listStudentSeizuresAction(
  kidId: number,
): Promise<SeizureItem[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  /* A child outside their rooms reads as a child with no logs, rather than as
     a refusal that confirms there are some. */
  if (!(await canReadKid(user, kidId, "seizures"))) return [];
  return seizuresByStudent(kidId);
}

export async function createSeizureAction(
  input: unknown,
): Promise<ActionResult> {
  const user = await requireSchoolUser("seizures", "write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const parsed = parse(input);
  if (!parsed.ok) return parsed;
  if (!(await canReadKid(user, parsed.data.kid_id, "seizures")))
    return { ok: false, error: NOT_THEIR_STUDENT };
  // Web sets user_id = current user.
  const id = await createSeizure({ ...parsed.data, user_id: user.id }, user.id);
  revalidatePath(ROUTES.schoolAdmin.seizures);
  revalidatePath(ROUTES.schoolAdmin.seizureLogs(parsed.data.kid_id));
  return { ok: true, id };
}

export async function updateSeizureAction(
  id: number,
  input: unknown,
): Promise<ActionResult> {
  const user = await requireSchoolUser("seizures", "write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const parsed = parse(input);
  if (!parsed.ok) return parsed;
  /* The child it is about now, and the child it would be about after — an edit
     must not be a way into, or out of, somebody else's record. */
  const existing = await getSeizure(id);
  if (!existing || existing.kid_id == null)
    return {
      ok: false,
      error: "We could not find that seizure log. It may have been removed.",
    };
  const reachable =
    (await canReadKid(user, existing.kid_id, "seizures")) &&
    (existing.kid_id === parsed.data.kid_id ||
      (await canReadKid(user, parsed.data.kid_id, "seizures")));
  if (!reachable) return { ok: false, error: NOT_THEIR_STUDENT };
  const ok = await updateSeizure(
    id,
    { ...parsed.data, user_id: user.id },
    user.id,
  );
  if (!ok)
    return {
      ok: false,
      error: "We could not find that seizure log. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.seizures);
  revalidatePath(ROUTES.schoolAdmin.seizureLogs(parsed.data.kid_id));
  return { ok: true, id };
}

export async function deleteSeizureAction(
  id: number,
  kidId?: number,
): Promise<ActionResult> {
  const user = await requireSchoolUser("seizures", "write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const existing = await getSeizure(id);
  if (!existing || existing.kid_id == null)
    return {
      ok: false,
      error: "We could not find that seizure log. It may have been removed.",
    };
  if (!(await canReadKid(user, existing.kid_id, "seizures")))
    return { ok: false, error: NOT_THEIR_STUDENT };
  const ok = await deleteSeizure(id, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that seizure log. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.seizures);
  if (kidId) revalidatePath(ROUTES.schoolAdmin.seizureLogs(kidId));
  return { ok: true };
}

/**
 * Name the member of staff who gives a child their medication.
 *
 * The ids arrived as a plain object and went to the service unread: no schema
 * at all, while `medicineAdminSchema` sat beside the others unused, and no
 * question about whose child it was. The API door for the same write asks both,
 * so this one does too.
 */
export async function assignMedicineAdminAction(
  input: unknown,
): Promise<
  { ok: true; data: MedicineAdminResult } | { ok: false; error: string }
> {
  const user = await requireSchoolUser("student_health", "write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const parsed = medicineAdminSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "Please fix the highlighted fields." };
  if (!(await canReadKid(user, parsed.data.student_id, "student_health")))
    return { ok: false, error: NOT_THEIR_STUDENT };
  const result = await assignMedicineAdminSvc(parsed.data, user.id);
  if (!result)
    return {
      ok: false,
      error: "We could not find that medication. It may have been removed.",
    };
  return { ok: true, data: result };
}
