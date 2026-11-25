import "server-only";

/**
 * Server-side role/access helpers layered on the session (CLAUDE.md §5).
 *
 * The session JWT carries `role`/`type` but not the part-time-teacher flag (it depends on
 * live room assignments), so that is resolved from the DB on demand — mirroring the legacy
 * `User::isPartTimeTeacher()` which was computed per request.
 */
import { ROLE } from "@/config/constants";
import { isTeacherPartTime } from "@/server/repositories/teachers.repository";
import type { AuthUser } from "@/types";

/**
 * Whether the user is a part-time Teacher (legacy `isPartTimeTeacher()`). Only Teachers
 * (role 2) can be part-time; every other role — and unauthenticated — is `false`, so the
 * DB query is skipped unless the user is actually a Teacher.
 */
export async function resolveIsPartTimeTeacher(
  user: AuthUser | null,
): Promise<boolean> {
  if (!user || user.role !== ROLE.TEACHER) return false;
  return isTeacherPartTime(user.id);
}
