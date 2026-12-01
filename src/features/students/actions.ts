"use server";

/**
 * Server actions for the Students feature — called from the web UI (list table + wizard).
 * Each action authenticates via the session cookie and enforces the school-portal roles
 * (the same gate as `src/proxy.ts`). Reads/writes delegate to the students service.
 *
 * Create/update receive `FormData` (so the profile image can be uploaded): a JSON
 * `payload` field plus an optional `image` file.
 */
import { revalidatePath } from "next/cache";

import { ROUTES } from "@/config/routes";
import { canReadKid } from "@/server/auth/kid-access";
import { fileOrKey } from "@/server/http";
import { officeCan } from "@/server/rbac/access";
import { officeUser, staffUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import { resolveTeacherKidScope } from "@/server/scope";
import type { Uploadable } from "@/server/storage";
import {
  markMedicationLog,
  medicationLogKidId,
} from "@/features/medical/services/medical.service";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

import {
  studentFormSchema,
  studentListQuerySchema,
  type GuardianInput,
  type MedicationInput,
  type PhysicianInput,
  type StudentFormInput,
} from "./schemas";
import {
  CARE_ADMIN_ONLY,
  careSave,
  dropsCareWithoutLeave,
} from "./services/care-access";
import {
  dropsParentWithoutLeave,
  FAMILY_ADMIN_ONLY,
  familyListFor,
  familySave,
  seesFamily,
} from "./services/family-access";
import {
  admissionNumberInUse,
  createStudent,
  deleteGuardian,
  deleteStudent,
  getStudent,
  listStudents,
  setStudentStatus,
  updateStudent,
} from "./services/students.service";
import type { StudentDetail, StudentListItem } from "./types";

type ActionResult<T = undefined> =
  | ({ ok: true } & (T extends undefined ? object : { data: T }))
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/** Staff — or a written role with `needed` on `module` (Students to read). */
async function requireSchoolUser(
  module = "students",
  needed: AccessLevel = "read",
): Promise<AuthUser | null> {
  return staffUser(module, needed);
}

/**
 * The record itself is the office's.
 *
 * A child's own details — their name, date of birth, address, family, the room
 * they are in, whether they are still on the roll — belong to whoever enrolled
 * them. A teacher works with the children already on their roster: the day's
 * care (medications, physicians), and the school's own work around them —
 * media, notes, incidents, seizures. That is the line the phone app draws
 * (`canEdit` vs `canEditCare` on the student's screen), and its API refuses the
 * rest of a teacher's payload rather than trusting it; the portal was letting
 * the same person in through the edit form.
 */
async function requireOfficeUser(): Promise<AuthUser | null> {
  /* A written role changes the record with Admin on Students — "enrol, edit
     and remove students". */
  return officeUser("students", "admin");
}

/** Editing the record: Write on Students for a written role. */
async function requireRecordEditor(): Promise<AuthUser | null> {
  return officeUser("students", "write");
}

/** What a teacher is told when they reach for the record itself. */
const OFFICE_ONLY = "Only the office can change a student's record.";

/** Paginated list — consumed by the client table (TanStack Query). */
export async function listStudentsAction(
  input: unknown,
): Promise<PageResult<StudentListItem>> {
  const user = await requireSchoolUser();
  if (!user) {
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };
  }
  const query = studentListQuerySchema.parse(input ?? {});
  return familyListFor(
    user,
    await listStudents(query, await resolveTeacherKidScope(user)),
  );
}

/** All matching students (no pagination) — for CSV export. */
export async function exportStudentsAction(
  input: unknown,
): Promise<StudentListItem[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  const base = studentListQuerySchema.parse(input ?? {});
  const result = await listStudents(
    { ...base, page: 1, pageSize: 5000 },
    await resolveTeacherKidScope(user),
  );
  return (await familyListFor(user, result)).items;
}

/** Mark a medication log as "Given" (legacy `marklog`). */
export async function markMedicationLogAction(
  kidId: number,
  logId: number,
): Promise<ActionResult> {
  const user = await requireSchoolUser("student_health", "write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };

  /*
   * A dose belongs to a child, and so does the right to sign for it.
   *
   * A teacher is given the children in their own rooms; the office, everyone.
   * The log's own row says whose dose this is — not the id the page sent
   * alongside it, which is why both are checked.
   */
  const kid = await medicationLogKidId(logId);
  if (
    kid == null ||
    kid !== kidId ||
    !(await canReadKid(user, kid, "student_health"))
  ) {
    return { ok: false, error: "This student isn't in your rooms." };
  }

  const ok = await markMedicationLog(logId, undefined, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that medication log. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.studentMedicationLog(kidId));
  return { ok: true };
}

export async function createStudentAction(
  formData: FormData,
): Promise<ActionResult<{ id: number }>> {
  /* Enrolling is Admin on Students for a written role; Write only edits. */
  const user = await requireOfficeUser();
  if (!user) return { ok: false, error: OFFICE_ONLY };

  const parsed = parsePayload(formData);
  if (!parsed.ok) return parsed;

  const matrix = parsed.data.admission_number?.trim();
  if (matrix && (await admissionNumberInUse(matrix))) {
    return {
      ok: false,
      error:
        "That Matrix Score is already used by another student. Please check the number.",
      fieldErrors: {
        admission_number:
          "That Matrix Score is already used by another student. Please check the number.",
      },
    };
  }

  // The whole user, not just the id: a teacher enrolling a student becomes
  // that student's assigned teacher (legacy `KidsController@store`).
  const id = await createStudent(
    await careSave(user, parsed.data),
    user,
    await fileFrom(formData),
  );
  revalidatePath(ROUTES.schoolAdmin.students);
  return { ok: true, data: { id } };
}

export async function updateStudentAction(
  id: number,
  formData: FormData,
): Promise<ActionResult<{ id: number }>> {
  const user = await requireRecordEditor();
  if (!user) return { ok: false, error: OFFICE_ONLY };
  /* A written role edits the children in its own scope, as the API does. */
  if (!(await canReadKid(user, id, "students"))) {
    return { ok: false, error: "This student isn't in your rooms." };
  }

  const parsed = parsePayload(formData);
  if (!parsed.ok) return parsed;
  /* No access on Parents: the family on file is left as it is. */
  const input = await familySave(user, parsed.data);
  /* Write adds and corrects parents; removing one is Admin. */
  if (await dropsParentWithoutLeave(user, id, input.guardians)) {
    return { ok: false, error: FAMILY_ADMIN_ONLY };
  }
  /* Judged on what the save would write: lists this role may not write are
     dropped by `careSave` first, so a form that never showed them is fine. */
  if (await dropsCareWithoutLeave(user, id, await careSave(user, input))) {
    return { ok: false, error: CARE_ADMIN_ONLY };
  }

  const matrix = input.admission_number?.trim();
  if (matrix && (await admissionNumberInUse(matrix, id))) {
    return {
      ok: false,
      error:
        "That Matrix Score is already used by another student. Please check the number.",
      fieldErrors: {
        admission_number:
          "That Matrix Score is already used by another student. Please check the number.",
      },
    };
  }

  const updated = await updateStudent(
    id,
    await careSave(user, input),
    user.id,
    await fileFrom(formData),
  );
  if (!updated)
    return {
      ok: false,
      error: "We could not find that student. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.students);
  /* "layout" so the edit form under the record is given up with it — a save
     made from one of them must not leave the other showing what was there
     before. */
  revalidatePath(ROUTES.schoolAdmin.studentDetail(id), "layout");
  return { ok: true, data: { id } };
}

/**
 * Save one list of a student's record — their medications, their physicians or
 * their family — from the tab that shows it.
 *
 * The endpoint takes the whole student, so the record is read back and the one
 * edited list is put in its place; everything else goes back exactly as it was.
 * A save that only carries the two care lists is applied as such, which is what
 * a teacher may write.
 */
export async function updateStudentListsAction(
  id: number,
  edits: {
    medications?: MedicationInput[];
    physicians?: PhysicianInput[];
    guardians?: GuardianInput[];
  },
): Promise<ActionResult> {
  /* The family is the office's list, or a written role's with Write on
     Students or Parents; the two care lists are whoever may write Medications. */
  const user = edits.guardians
    ? ((await officeUser("students", "write")) ??
      (await officeUser("parents", "write")))
    : await requireSchoolUser("student_health", "write");
  if (!user)
    return {
      ok: false,
      error: edits.guardians
        ? "Only the office can change a parent."
        : "Your role does not allow this. Ask the office if you need it.",
    };
  /* Write on Students alone does not reach a family set to No access. */
  if (edits.guardians && !(await seesFamily(user)))
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const isOffice = await officeCan(user, "students", "write");

  const student = await getStudent(id);
  if (!student)
    return {
      ok: false,
      error: "We could not find that student. It may have been removed.",
    };

  /*
   * The children already on their roster — which the comment above this
   * function has always said and the code never asked.
   *
   * `canReadKid` is imported here and used correctly ninety lines up, in
   * `markMedicationLogAction`; this path had only the portal role, so a
   * teacher could replace any child in the school's medication and physician
   * lists by sending that child's id.
   */
  const reach = edits.guardians
    ? isOffice
      ? "students"
      : "parents"
    : "student_health";
  if (!(await canReadKid(user, id, reach))) {
    return { ok: false, error: "This student isn't in your rooms." };
  }
  /* Write adds and corrects parents; removing one is Admin. */
  if (await dropsParentWithoutLeave(user, id, edits.guardians)) {
    return { ok: false, error: FAMILY_ADMIN_ONLY };
  }
  if (await dropsCareWithoutLeave(user, id, edits)) {
    return { ok: false, error: CARE_ADMIN_ONLY };
  }

  const input: StudentFormInput = {
    ...formInputFromDetail(student),
    ...(edits.medications ? { medications: edits.medications } : {}),
    ...(edits.physicians ? { physicians: edits.physicians } : {}),
    ...(edits.guardians ? { guardians: edits.guardians } : {}),
  };

  const parsed = studentFormSchema.safeParse(input);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      ok: false,
      error: first?.message ?? "This record could not be saved.",
    };
  }

  const scope = edits.guardians
    ? isOffice
      ? "full"
      : "parents"
    : "care-lists";
  const saved = await updateStudent(id, parsed.data, user.id, null, scope);
  if (!saved)
    return {
      ok: false,
      error: "We could not find that student. It may have been removed.",
    };
  /* The record and the edit form under it, together — see `updateStudentAction`. */
  revalidatePath(ROUTES.schoolAdmin.studentDetail(id), "layout");
  revalidatePath(ROUTES.schoolAdmin.students);
  return { ok: true };
}

/** The record as the form holds it — everything the payload builder reads. */
function formInputFromDetail(student: StudentDetail): StudentFormInput {
  return {
    name: student.name ?? "",
    admission_number: student.admission_number ?? undefined,
    dob: student.dob ?? undefined,
    attend_days: student.attend_days,
    gender: student.gender ?? undefined,
    place_of_birth: student.place_of_birth ?? undefined,
    joining_date: student.joining_date ?? undefined,
    status: student.status,
    disease: student.disease ?? undefined,
    assigned_teacher: student.assigned_teacher ?? undefined,
    room_id: student.room_id ?? undefined,
    part_time_room_id: student.part_time_room_id ?? null,
    grade: student.grade ?? undefined,
    education_mode: student.education_mode ?? undefined,
    address: student.address ?? undefined,
    street: student.street ?? undefined,
    city: student.city ?? undefined,
    state: student.state ?? undefined,
    country: student.country ?? undefined,
    postcode: student.postcode ?? undefined,
    guardians: student.guardians.map((g) => ({
      id: g.id,
      name: g.name ?? "",
      relationship: g.relationship ?? undefined,
      phone_number: g.phone_number ?? "",
      email: g.email ?? "",
      address: g.address ?? undefined,
      is_primary: g.is_primary,
      parent_priority: g.parent_priority,
    })),
    em_parent_name: student.em_parent_name ?? undefined,
    em_relationship: student.em_relationship ?? undefined,
    em_phone_number: student.em_phone_number ?? undefined,
    em_email: student.em_email ?? undefined,
    authorized_pickup: student.authorized_pickup ?? undefined,
    allergies: student.allergies ?? undefined,
    food_cond: student.food_cond ?? undefined,
    food_cond_desc: student.food_cond_desc ?? undefined,
    medication: student.medication ?? undefined,
    ditary_rest: student.ditary_rest ?? undefined,
    kid_dis: student.kid_dis ?? undefined,
    kid_dis_desc: student.kid_dis_desc ?? undefined,
    disability: student.disability ?? undefined,
    disability_desc: student.disability_desc ?? undefined,
    behaviour: student.behaviour ?? undefined,
    behaviour_desc: student.behaviour_desc ?? undefined,
    accomodation: student.accomodation ?? undefined,
    accomodation_desc: student.accomodation_desc ?? undefined,
    summary: student.summary ?? undefined,
    medications: student.medications.map((m) => ({
      id: m.id,
      name: m.name ?? undefined,
      dosage: m.dosage ?? undefined,
      type: m.type ?? undefined,
      route: m.route ?? undefined,
      time: m.time ?? undefined,
      administer: m.administer ?? undefined,
      medication_given_by: m.medication_given_by ?? undefined,
    })),
    physicians: student.physicians.map((p) => ({
      id: p.id,
      name: p.name ?? undefined,
      email: p.email ?? undefined,
      phone: p.phone ?? undefined,
      type: p.type ?? undefined,
    })),
  };
}

export async function deleteStudentAction(id: number): Promise<ActionResult> {
  /* Removing a child marks rows in a dozen tables and stops a login. The app
     keeps it behind the same door as the record, and its API is admin-only. */
  const user = await requireOfficeUser();
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const ok = await deleteStudent(id, user.id);
  return ok
    ? { ok: true }
    : {
        ok: false,
        error: "We could not find that student. It may have been removed.",
      };
}

/** Delete a single guardian/parent from a student (legacy `deleteParent`). */
export async function deleteGuardianAction(id: number): Promise<ActionResult> {
  /* Removing a parent is Admin on Students or on Parents; Write only edits. */
  const user =
    (await requireOfficeUser()) ?? (await officeUser("parents", "admin"));
  if (!user) return { ok: false, error: FAMILY_ADMIN_ONLY };
  const res = await deleteGuardian(id, user.id);
  if (!res.ok) {
    return { ok: false, error: res.error ?? "Unable to delete parent." };
  }
  /*
   * The record and the form it opens, not only the list.
   *
   * A parent was marked gone and the office still saw them — on the child's own
   * page, and again in the edit form — because only the list was given up here
   * while both of those are their own routes, answering from what they held
   * before. "layout" lets go of the child's segment and everything under it, so
   * `/students/42` and `/students/42/edit` are both read again.
   */
  if (res.kidId) {
    revalidatePath(ROUTES.schoolAdmin.studentDetail(res.kidId), "layout");
  }
  revalidatePath(ROUTES.schoolAdmin.students);
  return { ok: true };
}

export async function setStudentStatusAction(
  id: number,
  status: number,
): Promise<ActionResult> {
  /* On the roll or not is the record's own state — the office's call. */
  const user = await requireOfficeUser();
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const ok = await setStudentStatus(id, status, user.id);
  return ok
    ? { ok: true }
    : {
        ok: false,
        error: "We could not find that student. It may have been removed.",
      };
}

/* -------------------------------------------------------------------------- */

function parsePayload(
  formData: FormData,
):
  | { ok: true; data: StudentFormInput }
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

  const result = studentFormSchema.safeParse(raw);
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
