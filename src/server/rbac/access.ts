import "server-only";

import { ROLE } from "@/config/constants";
import { assignedKidIds } from "@/server/repositories/assignments.repository";
import {
  kidsForParent,
  roomKidIdsForTeacherUser,
} from "@/server/repositories/attendance.repository";
import * as repo from "@/server/repositories/rbac.repository";
/**
 * What a person may do, worked out from the roles they hold.
 *
 * A member of staff under a written role (`users.role` = Custom) holds the
 * roles the office assigned them that are in force today, and nothing else —
 * a written role can give less than the built-in Staff role, so it replaces
 * it rather than adding to it. Everybody else holds the built-in role their
 * `users.role` number stands for. Where two roles disagree about a screen the
 * higher level wins, and with it the broader scope.
 *
 * Nothing here is enforced yet: the app still decides by `users.role`, and the
 * built-in roles are seeded to say exactly what that decides. This is the one
 * place the checks will ask once they move over, module by module.
 */
import {
  ACCESS,
  ACCESS_MODULES,
  reaches,
  ROLE_SCOPE,
  ROLE_SCOPE_ORDER,
  type AccessLevel,
  type RoleScope,
} from "@/features/roles/modules";
import type { AuthUser } from "@/types";

export interface ModuleAccess {
  level: AccessLevel;
  scope: RoleScope;
}

export type AccessMap = Record<string, ModuleAccess>;

const NO_ACCESS: ModuleAccess = { level: ACCESS.NONE, scope: ROLE_SCOPE.NONE };

const LEVELS = new Set<string>(Object.values(ACCESS));
const SCOPES = new Set<string>(Object.values(ROLE_SCOPE));

function asLevel(value: string): AccessLevel {
  return LEVELS.has(value) ? (value as AccessLevel) : ACCESS.NONE;
}

function asScope(value: string | null | undefined): RoleScope {
  return value && SCOPES.has(value) ? (value as RoleScope) : ROLE_SCOPE.NONE;
}

function broader(a: RoleScope, b: RoleScope): RoleScope {
  return ROLE_SCOPE_ORDER.indexOf(a) <= ROLE_SCOPE_ORDER.indexOf(b) ? a : b;
}

/**
 * Several roles folded into one map: per module, the highest level, and the
 * broadest scope among the roles that grant that level.
 *
 * Pure, so the rule can be tested on its own.
 */
export function mergeAccess(
  roles: {
    scope: string;
    access: { module: string; level: string; scope: string | null }[];
  }[],
): AccessMap {
  const out: AccessMap = {};
  for (const role of roles) {
    for (const row of role.access) {
      const level = asLevel(row.level);
      if (level === ACCESS.NONE) continue;
      const scope = asScope(row.scope ?? role.scope);
      const current = out[row.module];
      if (!current || !reaches(current.level, level)) {
        out[row.module] = { level, scope };
      } else if (current.level === level) {
        out[row.module] = { level, scope: broader(current.scope, scope) };
      }
    }
  }
  return out;
}

/*
 * Access is read on every request, so it is kept per person and read again
 * only once a role or an assignment has changed since — on any server, the
 * proxy's copy included — or the day has turned, which can start or end an
 * assignment. The stamp is in whole seconds, so an entry made within the
 * second of the last change is not trusted: a second write in that second
 * would not move it. The stamp itself is asked at most once a second.
 */
const STAMP_MS = 1_000;
const cache = new Map<number, { at: number; day: string; map: AccessMap }>();
let stamp: { at: number; value: number } | null = null;

export function clearAccessCache(): void {
  cache.clear();
  stamp = null;
}

async function lastChange(now: number): Promise<number> {
  if (!stamp || now - stamp.at >= STAMP_MS) {
    stamp = { at: now, value: await repo.accessStamp() };
  }
  return stamp.value;
}

export async function accessFor(user: AuthUser): Promise<AccessMap> {
  const now = Date.now();
  const day = new Date(now).toDateString();
  const changed = await lastChange(now);
  const hit = cache.get(user.id);
  if (hit && hit.day === day && hit.at >= changed + STAMP_MS) return hit.map;

  const roleIds: number[] = [];
  if (user.role === ROLE.CUSTOM) {
    roleIds.push(...(await repo.activeRoleIdsForUser(user.id, new Date())));
  } else if (user.role != null) {
    const builtIn = await repo.findSystemRoleForLegacy(user.role);
    if (builtIn) roleIds.push(Number(builtIn.id));
  }
  const ids = [...new Set(roleIds)];
  const [roles, access] = await Promise.all([
    Promise.all(ids.map((id) => repo.findRole(id))),
    repo.accessForRoles(ids),
  ]);
  const map = mergeAccess(
    roles
      .filter((role) => role !== null)
      .map((role) => ({
        scope: role.scope,
        access: access.filter((row) => Number(row.role_id) === Number(role.id)),
      })),
  );
  cache.set(user.id, { at: now, day, map });
  return map;
}

/** One module's level and scope for this person. */
export async function moduleAccess(
  user: AuthUser,
  module: string,
): Promise<ModuleAccess> {
  return (await accessFor(user))[module] ?? NO_ACCESS;
}

/** Whether this person reaches at least `needed` on `module`. */
export async function can(
  user: AuthUser,
  module: string,
  needed: AccessLevel,
): Promise<boolean> {
  return reaches((await moduleAccess(user, module)).level, needed);
}

/** Every module, with "none" filled in — for a screen that lists them all. */
export async function fullAccessFor(user: AuthUser): Promise<AccessMap> {
  const map = await accessFor(user);
  return Object.fromEntries(
    ACCESS_MODULES.map((m) => [m.key, map[m.key] ?? NO_ACCESS]),
  );
}

/** Every module's level alone — what the sidebar and the proxy read. */
export async function levelsFor(
  user: AuthUser,
): Promise<Record<string, AccessLevel>> {
  const map = await accessFor(user);
  return Object.fromEntries(
    ACCESS_MODULES.map((m) => [m.key, map[m.key]?.level ?? ACCESS.NONE]),
  );
}

/* ------------------------- what code asks of a role ------------------------- */

/**
 * The children a person's records on `module` are about.
 *
 * `undefined` is every child; `[]` is none. Built-in roles keep their own
 * rules elsewhere — this answers for staff under a written role, from the
 * scope the role (or that one screen) was given. "Assigned" is the children
 * the School Admin assigned to this person by name.
 */
export async function kidScopeFor(
  user: AuthUser,
  module: string,
): Promise<number[] | undefined> {
  const { level, scope } = await moduleAccess(user, module);
  if (level === ACCESS.NONE) return [];
  switch (scope) {
    case ROLE_SCOPE.ALL:
      return undefined;
    case ROLE_SCOPE.ROOMS:
      return roomKidIdsForTeacherUser(user.id);
    case ROLE_SCOPE.ASSIGNED:
      return assignedKidIds(user.id);
    case ROLE_SCOPE.OWN_CHILDREN:
      return (await kidsForParent(user.id)).map((kid) => Number(kid.id));
    default:
      return [];
  }
}

/**
 * The question code asks as "is this the office?", put to a role instead.
 *
 * School Admin is the office and may do everything. Staff under a written role
 * may do what their level on `module` reaches. Everybody else — a teacher, a
 * parent — answers as before: not the office.
 */
export async function officeCan(
  user: AuthUser,
  module: string,
  needed: AccessLevel,
): Promise<boolean> {
  if (user.role === ROLE.SCHOOL_ADMIN) return true;
  if (user.role === ROLE.CUSTOM) return can(user, module, needed);
  return false;
}
