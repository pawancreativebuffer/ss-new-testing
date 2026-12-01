import "server-only";

/**
 * Who may take a parent off a child's record.
 *
 * Write on Students or on Parents adds and corrects parents; removing one is
 * Admin on either, as removing anything is. The family is saved as a whole
 * list, so a removal shows as the list coming back shorter than the one on
 * file. Built-in roles keep their own rules and are untouched.
 */
import { ROLE } from "@/config/constants";
import { can } from "@/server/rbac/access";
import * as repo from "@/server/repositories/students.repository";
import type { AuthUser } from "@/types";

import type { GuardianInput, StudentFormInput } from "../schemas";
import type { StudentDetail, StudentListItem } from "../types";

export const FAMILY_ADMIN_ONLY =
  "Removing a parent needs Admin on Students or Parents.";

/** Whether this person may remove a child's parents. */
export async function removesParents(user: AuthUser): Promise<boolean> {
  if (user.role !== ROLE.CUSTOM) return true;
  return (
    (await can(user, "students", "admin")) ||
    (await can(user, "parents", "admin"))
  );
}

/** Whether this save takes a parent off that this person may not remove. */
export async function dropsParentWithoutLeave(
  user: AuthUser,
  kidId: number,
  guardians: readonly GuardianInput[] | undefined,
): Promise<boolean> {
  if (!guardians || (await removesParents(user))) return false;
  return guardians.length < (await repo.countActiveGuardians(kidId));
}

/** Whether this person may read a child's parents and emergency contact. */
export async function seesFamily(user: AuthUser): Promise<boolean> {
  return user.role !== ROLE.CUSTOM || can(user, "parents", "read");
}

/**
 * The record, with the family taken out for someone with No access on
 * Parents: the parents, the primary guardian's columns, the emergency contact
 * and the authorized pickup.
 */
export async function familyFor<T extends StudentDetail>(
  user: AuthUser,
  student: T,
): Promise<T> {
  if (await seesFamily(user)) return student;
  return {
    ...student,
    guardians: [],
    guardian_name: null,
    guardian_relationship: null,
    guardian_phone_number: null,
    guardian_address: null,
    guardian_email: null,
    em_parent_name: null,
    em_relationship: null,
    em_phone_number: null,
    em_email: null,
    authorized_pickup: null,
  };
}

/**
 * A save, with the family dropped for someone with No access on Parents.
 *
 * A field left out of a save is left as it is, so the family on file survives
 * a form that never showed it.
 */
export async function familySave(
  user: AuthUser,
  input: StudentFormInput,
): Promise<StudentFormInput> {
  if (await seesFamily(user)) return input;
  return {
    ...input,
    guardians: undefined,
    em_parent_name: undefined,
    em_relationship: undefined,
    em_phone_number: undefined,
    em_email: undefined,
    authorized_pickup: undefined,
  };
}

/** A page of the roster, with each primary guardian taken out the same way. */
export async function familyListFor<T extends { items: StudentListItem[] }>(
  user: AuthUser,
  result: T,
): Promise<T> {
  if (await seesFamily(user)) return result;
  return {
    ...result,
    items: result.items.map((item) => ({
      ...item,
      guardian_name: null,
      guardian_phone_number: null,
    })),
  };
}
