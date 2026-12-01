import "server-only";

import { ROLE } from "@/config/constants";
import { can } from "@/server/rbac/access";
import { activeUserRole } from "@/server/repositories/users.repository";
import type { AuthUser } from "@/types";

import { getTeacher } from "./teachers.service";

/*
 * The limits on a written role over staff records, shared by the portal's
 * actions and the app's API so both draw the same line.
 */

/**
 * What a written role may not do to a staff record, whatever its level.
 *
 * Sign-in is by the phone on the account, so changing a School Admin's record
 * (or switching it off) is a way into the office's own account. A written role
 * leaves those records alone; the office keeps them.
 */
export async function guardsSchoolAdmin(
  user: AuthUser,
  teacherId: number,
): Promise<string | null> {
  if (user.role !== ROLE.CUSTOM) return null;
  const teacher = await getTeacher(teacherId);
  if (!teacher?.user_id) return null;
  const account = await activeUserRole(Number(teacher.user_id));
  return account?.role === ROLE.SCHOOL_ADMIN
    ? "Only the office can change a School Admin's record."
    : null;
}

/**
 * Who may give a role from the staff form: School Admin — never a written
 * role, and never to themselves. Anyone else's form leaves the role as it is.
 */
export async function mayGiveRole(
  user: AuthUser,
  targetUserId: number | null,
): Promise<boolean> {
  if (targetUserId !== null && targetUserId === user.id) return false;
  return user.role === ROLE.SCHOOL_ADMIN;
}

/**
 * The status a save may write.
 *
 * Activating and deactivating a member of staff is Admin on Staff list; Write
 * adds and edits. The form always carries a status, so for a written role
 * without Admin the one on file is kept, whatever the form said.
 */
export async function statusToSave(
  user: AuthUser,
  wanted: number,
  onFile: number | null | undefined,
): Promise<number> {
  if (user.role !== ROLE.CUSTOM || onFile == null) return wanted;
  return (await can(user, "staff", "admin")) ? wanted : onFile;
}
