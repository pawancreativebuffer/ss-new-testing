import "server-only";

/**
 * Role-based data scoping shared by the Students and Attendance features. Reproduces the
 * legacy room-based teacher scope (`schoolManagement\KidsController::index`): a plain
 * **Teacher** (role 2) only sees students in the rooms they are assigned to teach, while
 * **Admin / School-Admin** see the whole school. Keeping this in one helper guarantees the
 * Students list and every Attendance tab (web + `/api`) apply the *same* roster to a teacher.
 */
import { ROLE } from "@/config/constants";
import { kidScopeFor } from "@/server/rbac/access";
import { roomKidIdsForTeacherUser } from "@/server/repositories/attendance.repository";
import type { AuthUser } from "@/types";

/**
 * Kid-id restriction for a logged-in user:
 * - `undefined` → no restriction (school-admin sees everyone).
 * - `number[]`  → the ids of students the teacher may see (empty array = none).
 *
 * Staff under a written role get the children their role reaches on `module`
 * — never "everyone" by default, which is what a role that is not Teacher
 * would otherwise fall through to.
 */
export async function resolveTeacherKidScope(
  user: AuthUser,
  module = "students",
): Promise<number[] | undefined> {
  if (user.role === ROLE.CUSTOM) return kidScopeFor(user, module);
  if (user.role !== ROLE.TEACHER) return undefined;
  return roomKidIdsForTeacherUser(user.id);
}
