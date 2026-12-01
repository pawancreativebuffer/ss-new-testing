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

import type { GuardianInput } from "../schemas";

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
