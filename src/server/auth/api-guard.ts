import "server-only";

/**
 * Authorization helpers for mobile-API route handlers. Resolve the Bearer-token user and
 * enforce who may call the route. Each returns either the user or a ready-to-send JSON
 * error response.
 *
 * Two levels, deliberately:
 *  - `authorizeSchoolApi` — anyone with a place in the school portal (School Admin,
 *    Teacher). The API equivalent of `schoolManagementAccess` (CLAUDE.md §5). Staff under a
 *    written role pass only on a route that names its module, by their level there.
 *  - `authorizeAdminApi` — the office only. Staff records are the office's business: a
 *    teacher has no reason to read a colleague's salary or address, let alone edit or
 *    delete them. The school year is the office's too: the calendar is read by everybody
 *    and written by the office, which is what both the portal and the app already show —
 *    writing it was the one place the API was looser than either of them.
 */
import { ROLE, SCHOOL_PORTAL_ROLES, type Role } from "@/config/constants";
import { getBearerUser } from "@/server/auth/session";
import { jsonError } from "@/server/http";
import { can } from "@/server/rbac/access";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

/**
 * What a route asks of a written role: its level on a module (or on any one
 * of several), or — with `module: null` — only that it is staff, for a
 * person's own things.
 */
export interface WrittenRoleNeed {
  module: string | readonly string[] | null;
  needed?: AccessLevel;
}

/** Whether a written role reaches `needed` on the module, or on one of them. */
async function meets(user: AuthUser, need: WrittenRoleNeed): Promise<boolean> {
  if (need.module === null) return true;
  const modules = typeof need.module === "string" ? [need.module] : need.module;
  for (const screen of modules) {
    if (await can(user, screen, need.needed ?? "read")) return true;
  }
  return false;
}

const NOT_IN_ROLE =
  "Your role does not allow this. Ask the office if you need it.";

type Authorized =
  | { user: AuthUser; response?: undefined }
  | { user?: undefined; response: ReturnType<typeof jsonError> };

export async function authorizeSchoolApi(
  request: Request,
  /** Omitted: the route has not been taught written roles, and refuses them. */
  written?: WrittenRoleNeed,
): Promise<Authorized> {
  const user = await getBearerUser(request, { writtenRole: true });
  if (!user)
    return {
      response: jsonError(
        "Your session has expired. Please sign in again.",
        401,
      ),
    };
  /* Refused, not signed out: a route not yet taught written roles answers 403
     so the app keeps the person signed in. */
  if (user.role === ROLE.CUSTOM && !written) {
    return { response: jsonError(NOT_IN_ROLE, 403) };
  }
  if (user.role === ROLE.CUSTOM && written) {
    return (await meets(user, written))
      ? { user }
      : { response: jsonError(NOT_IN_ROLE, 403) };
  }
  if (!SCHOOL_PORTAL_ROLES.includes(user.role as Role)) {
    return {
      response: jsonError(
        "This part of the school portal is open to school staff only.",
        403,
      ),
    };
  }
  return { user };
}

/**
 * A route every signed-in role uses — a parent included — whose service
 * decides what each one sees. The built-in roles pass as before; a written
 * role passes by its level on the module named.
 */
export async function authorizeAnyApi(
  request: Request,
  written: WrittenRoleNeed,
): Promise<Authorized> {
  const user = await getBearerUser(request, { writtenRole: true });
  if (!user)
    return {
      response: jsonError(
        "Your session has expired. Please sign in again.",
        401,
      ),
    };
  if (user.role === ROLE.CUSTOM && !(await meets(user, written))) {
    return { response: jsonError(NOT_IN_ROLE, 403) };
  }
  return { user };
}

/** Roles that run the school office — the only ones who manage staff records. */
const ADMIN_ROLES: readonly Role[] = [ROLE.SCHOOL_ADMIN];

/**
 * Admin-only routes.
 *
 * The legacy middleware let a Teacher through everywhere an Admin went, which
 * meant any teacher could list the whole staff, open a colleague's record — pay
 * included — and delete them. That is carried over from the old portal, and it
 * stops here.
 */
export async function authorizeAdminApi(
  request: Request,
  /** A written role passes with this level (Admin unless said) on `module`. */
  written?: { module: string; needed?: AccessLevel },
): Promise<Authorized> {
  const user = await getBearerUser(request, { writtenRole: true });
  if (!user)
    return {
      response: jsonError(
        "Your session has expired. Please sign in again.",
        401,
      ),
    };
  if (user.role === ROLE.CUSTOM && !written) {
    return { response: jsonError(NOT_IN_ROLE, 403) };
  }
  if (user.role === ROLE.CUSTOM && written) {
    return (await can(user, written.module, written.needed ?? "admin"))
      ? { user }
      : { response: jsonError(NOT_IN_ROLE, 403) };
  }
  if (!ADMIN_ROLES.includes(user.role as Role)) {
    return {
      response: jsonError("Only the school office can do this.", 403),
    };
  }
  return { user };
}
