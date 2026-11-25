import "server-only";

/**
 * The doors every feature's server actions open with.
 *
 * Each `actions.ts` used to carry its own copy of "signed in, and one of these
 * roles": a school-portal door (Teacher, School Admin) and an office door
 * (School Admin). These are those two doors, with staff under a written role
 * let through by their level on the screen the action belongs to. The
 * built-in roles answer exactly as the copies did.
 *
 * No session goes to the login page rather than reading as an empty school: a
 * session runs out in the middle of an afternoon, and an empty roster under the
 * person's own name was read as the data being gone.
 */
import { redirect } from "next/navigation";

import {
  OFFICE_ROLES,
  ROLE,
  SCHOOL_PORTAL_ROLES,
  type Role,
} from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/rbac/access";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

/**
 * A member of staff — Teacher, School Admin, or a written role reaching
 * `needed` on `module`. `module` null is a person's own work, which any member
 * of staff may reach.
 */
export async function staffUser(
  module: string | null,
  needed: AccessLevel = "read",
): Promise<AuthUser | null> {
  const user = await getCurrentUser();
  if (!user) redirect(ROUTES.auth.login);
  if (user.role === ROLE.CUSTOM) {
    return module === null || (await can(user, module, needed)) ? user : null;
  }
  return SCHOOL_PORTAL_ROLES.includes(user.role as Role) ? user : null;
}

/**
 * The office — School Admin, or a written role reaching `needed` on `module`
 * (Admin unless the action says otherwise).
 */
export async function officeUser(
  module: string,
  needed: AccessLevel = "admin",
): Promise<AuthUser | null> {
  const user = await getCurrentUser();
  if (!user) redirect(ROUTES.auth.login);
  if (user.role === ROLE.CUSTOM) {
    return (await can(user, module, needed)) ? user : null;
  }
  return OFFICE_ROLES.includes(user.role as Role) ? user : null;
}
