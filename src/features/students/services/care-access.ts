import "server-only";

/**
 * A child's care lists — the medications they are on and the doctors behind
 * them — are their own module, "Medications & physicians".
 *
 * The student record carries them, so a written role that may open the record
 * but not that module would otherwise read and rewrite them through it. These
 * helpers take them out. Built-in roles keep their own rules and are untouched.
 */
import { ROLE } from "@/config/constants";
import { can } from "@/server/rbac/access";
import * as repo from "@/server/repositories/students.repository";
import type { AuthUser } from "@/types";

import type { StudentFormInput } from "../schemas";
import type { StudentDetail } from "../types";

/** Whether this person may read a child's medications and physicians. */
export async function seesCare(user: AuthUser): Promise<boolean> {
  return user.role !== ROLE.CUSTOM || can(user, "student_health", "read");
}

/** The record, with the care lists emptied for someone who may not see them. */
export async function careFor(
  user: AuthUser,
  student: StudentDetail,
): Promise<StudentDetail> {
  if (await seesCare(user)) return student;
  return { ...student, medications: [], medicationsAll: [], physicians: [] };
}

/**
 * A save, with the care lists dropped for someone who may not write them.
 *
 * A list left out of a save is left as it is, so the lists on file survive a
 * form that never showed them.
 */
export async function careSave(
  user: AuthUser,
  input: StudentFormInput,
): Promise<StudentFormInput> {
  if (user.role !== ROLE.CUSTOM || (await can(user, "student_health", "write")))
    return input;
  return { ...input, medications: undefined, physicians: undefined };
}

export const CARE_ADMIN_ONLY =
  "Removing a medication or physician needs Admin on Medications & physicians.";

/**
 * Whether this save takes a medication or physician off that this person may
 * not remove.
 *
 * Write on Medications & physicians adds and corrects the care lists; removing
 * from them is Admin, as removing anything is. The lists are saved whole, so a
 * removal shows as a list coming back shorter than the one on file.
 */
export async function dropsCareWithoutLeave(
  user: AuthUser,
  kidId: number,
  input: Pick<StudentFormInput, "medications" | "physicians">,
): Promise<boolean> {
  if (!input.medications && !input.physicians) return false;
  if (user.role !== ROLE.CUSTOM || (await can(user, "student_health", "admin")))
    return false;
  if (
    input.medications &&
    input.medications.length < (await repo.medicationsByKid(kidId)).length
  )
    return true;
  return Boolean(
    input.physicians &&
    input.physicians.length < (await repo.physiciansByKid(kidId)).length,
  );
}
