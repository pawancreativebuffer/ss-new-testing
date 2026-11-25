import { ROLE, type Role } from "@/config/constants";
import { getBearerUser } from "@/server/auth/session";
import { jsonError } from "@/server/http";
import { kidScopeFor } from "@/server/rbac/access";
import { kidsForParent } from "@/server/repositories/attendance.repository";
import { kidIdsInTeacherRooms } from "@/server/repositories/incidents.repository";
import { kidIdByAttendeeUserId } from "@/server/repositories/recipients.repository";
import type { AuthUser } from "@/types";

type Authorized =
  | { user: AuthUser; response?: undefined }
  | { user?: undefined; response: ReturnType<typeof jsonError> };

/**
 * May this caller read this child?
 *
 * One question asked in one place, because the answer is the same wherever a
 * child's record is opened — their details, their medication log, their
 * seizures. The office reads any child; a teacher the children in their rooms;
 * a family their own, and nobody else's.
 *
 * This exists because those endpoints were school-portal-only, which shut a
 * parent out of their own child's medication and seizure history — the part of
 * the record a family most needs — while the alternative, opening them to every
 * logged-in account, would hand one family another family's medical notes.
 */
export async function authorizeKidApi(
  request: Request,
  kidId: number,
  /** The screen asking — named, it lets a written role in by its reach there. */
  module?: string,
): Promise<Authorized> {
  const user = await getBearerUser(request, { writtenRole: true });
  if (!user)
    return {
      response: jsonError(
        "Your session has expired. Please sign in again.",
        401,
      ),
    };

  /* A route not yet taught written roles refuses them, without signing out. */
  if (user.role === ROLE.CUSTOM && !module) {
    return {
      response: jsonError(
        "Your role does not allow this. Ask the office if you need it.",
        403,
      ),
    };
  }
  if (await canReadKid(user, kidId, module)) return { user };
  return {
    response: jsonError(
      "This student's records are open to their family and their own teachers only.",
      403,
    ),
  };
}

/**
 * The same question asked with a student's *user* id.
 *
 * Some of the legacy lists carry `kids.user_id` rather than the kid id — the
 * notes queue is one — so the id is turned back into the child before the rule
 * is applied. An id that belongs to no child is nobody's to act on.
 */
export async function canReadStudentUser(
  user: AuthUser,
  studentUserId: number,
  module = "students",
): Promise<boolean> {
  const kidId = await kidIdByAttendeeUserId(studentUserId);
  if (kidId == null) return false;
  return canReadKid(user, kidId, module);
}

/**
 * The same rule, for a caller that has already resolved its user.
 *
 * Staff under a written role reach the children their role reaches on
 * `module` — the screen asking.
 */
export async function canReadKid(
  user: AuthUser,
  kidId: number,
  module = "students",
): Promise<boolean> {
  const role = user.role as Role;
  if (role === ROLE.SCHOOL_ADMIN) return true;

  if (role === ROLE.CUSTOM) {
    const scope = await kidScopeFor(user, module);
    return scope === undefined || scope.includes(kidId);
  }

  if (role === ROLE.TEACHER) {
    const kids = await kidIdsInTeacherRooms(user.id);
    return kids.includes(kidId);
  }

  if (role === ROLE.PARENT) {
    const kids = await kidsForParent(user.id);
    return kids.some((kid) => Number(kid.id) === kidId);
  }

  return false;
}
