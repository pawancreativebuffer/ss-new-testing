import "server-only";

/**
 * A member of staff's pay belongs to Payroll, not to the staff list.
 *
 * The staff record carries it, so a written role that may open the record but
 * not Payroll would otherwise read and rewrite it through the record. These
 * helpers take it out. Built-in roles keep their own rules and are untouched.
 */
import { ROLE } from "@/config/constants";
import { can } from "@/server/rbac/access";
import type { AuthUser } from "@/types";

import type { TeacherFormInput } from "../schemas";
import type { TeacherDetail } from "../types";

/** Whether this person may read a colleague's pay. */
export async function seesPay(user: AuthUser): Promise<boolean> {
  return user.role !== ROLE.CUSTOM || can(user, "payroll", "read");
}

/** The record, with the pay emptied for someone who may not see it. */
export async function payFor(
  user: AuthUser,
  teacher: TeacherDetail,
): Promise<TeacherDetail> {
  if (await seesPay(user)) return teacher;
  return { ...teacher, salary: null, salary_type: null };
}

/**
 * A save, with the pay dropped for someone who may not write it.
 *
 * A field left out of a save is left as it is, so the pay on file survives a
 * form that never showed it.
 */
export async function paySave(
  user: AuthUser,
  input: TeacherFormInput,
): Promise<TeacherFormInput> {
  if (user.role !== ROLE.CUSTOM || (await can(user, "payroll", "write")))
    return input;
  return { ...input, salary: undefined, salary_type: undefined };
}
