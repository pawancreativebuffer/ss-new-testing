import "server-only";

/**
 * Writing roles.
 *
 * Built-in roles say what each kind of account does in the app today. They are
 * never changed here — the account types keep their own rules, and a role
 * that differs is a copy. School admin and Parent are not on this page at all:
 * School admin is the top of the app, so the school always has somebody who
 * can reach everything, and a parent sees their own children and nothing else
 * whatever a role says. Both keep the rules their account type has always had.
 */
import { ROLE } from "@/config/constants";
import { logActivity } from "@/server/audit";
import { auditDiff } from "@/server/audit/diff";
import { ApiError } from "@/server/http";
import { clearAccessCache } from "@/server/rbac/access";
import * as repo from "@/server/repositories/rbac.repository";
import type { AuthUser } from "@/types";

import {
  ACCESS,
  ACCESS_MODULES,
  ROLE_SCOPE,
  type AccessLevel,
  type RoleScope,
} from "../modules";
import type { RoleFormInput } from "../schemas";
import type { RoleListItem } from "../types";

const LEVELS = new Set<string>(Object.values(ACCESS));
const SCOPES = new Set<string>(Object.values(ROLE_SCOPE));

/** Built-in roles the page neither shows nor changes. */
const FIXED_ROLES = new Set(["school_admin", "parent"]);

function isFixed(role: { system_key: string | null }): boolean {
  return role.system_key !== null && FIXED_ROLES.has(role.system_key);
}

export async function listRoles(): Promise<RoleListItem[]> {
  const [all, holders] = await Promise.all([
    repo.listRoles(),
    repo.holderCounts(),
  ]);
  const roles = all.filter((role) => !isFixed(role));
  const access = await repo.accessForRoles(roles.map((r) => Number(r.id)));
  return roles.map((role) => {
    const levels = new Map(
      access
        .filter((row) => Number(row.role_id) === Number(role.id))
        .map((row) => [row.module, row.level]),
    );
    return {
      id: Number(role.id),
      name: role.name,
      description: role.description,
      scope: (SCOPES.has(role.scope) ? role.scope : "none") as RoleScope,
      is_system: role.is_system,
      system_key: role.system_key,
      holders: holders.get(Number(role.id)) ?? 0,
      access: Object.fromEntries(
        ACCESS_MODULES.map((m) => {
          const level = levels.get(m.key);
          return [
            m.key,
            (level && LEVELS.has(level) ? level : ACCESS.NONE) as AccessLevel,
          ];
        }),
      ),
    };
  });
}

/** The levels as the log keeps them — one readable line per role. */
function accessLine(access: Record<string, string>): string {
  return ACCESS_MODULES.filter(
    (m) => access[m.key] && access[m.key] !== ACCESS.NONE,
  )
    .map((m) => `${m.label}: ${access[m.key]}`)
    .join(", ");
}

export async function saveRole(
  input: RoleFormInput,
  user: AuthUser,
): Promise<number> {
  const existing = input.id ? await repo.findRole(input.id) : null;
  if (input.id && !existing) {
    throw new ApiError("That role no longer exists.", 404);
  }
  if (existing?.is_system) {
    throw new ApiError(
      `${existing.name} keeps the access its account type has always had. Make a copy to change it.`,
      422,
    );
  }
  const name = input.name.trim();
  const scope = input.scope;
  if (await repo.findRoleByName(name, input.id)) {
    throw new ApiError("There is already a role with that name.", 422);
  }
  /* Every module, so a level taken away is written as "none". */
  const access = ACCESS_MODULES.map((m) => ({
    module: m.key,
    level: input.access[m.key] ?? ACCESS.NONE,
  }));
  const write = {
    name,
    description: input.description?.trim() || null,
    scope,
    access,
  };
  const after = {
    name,
    description: write.description,
    scope,
    access: accessLine(input.access),
  };

  if (!input.id) {
    const id = await repo.createRole(write, user.id);
    clearAccessCache();
    await logActivity({
      actorId: user.id,
      model: "Role",
      modelId: id,
      action: "created",
      changes: { fields: auditDiff({}, after) },
    });
    return id;
  }

  if (!existing) throw new ApiError("That role no longer exists.", 404);
  const before = {
    name: existing.name,
    description: existing.description,
    scope: existing.scope,
    access: accessLine(
      Object.fromEntries(
        (await repo.accessForRoles([input.id])).map((row) => [
          row.module,
          row.level,
        ]),
      ),
    ),
  };
  await repo.updateRole(input.id, write, user.id);
  clearAccessCache();
  await logActivity({
    actorId: user.id,
    model: "Role",
    modelId: input.id,
    action: "updated",
    changes: { fields: auditDiff(before, after) },
  });
  return input.id;
}

export async function deleteRole(id: number, user: AuthUser): Promise<void> {
  const existing = await repo.findRole(id);
  if (!existing) throw new ApiError("That role no longer exists.", 404);
  if (existing.is_system) {
    throw new ApiError("Built-in roles cannot be removed.", 422);
  }
  const holders = (await repo.holderCounts()).get(id) ?? 0;
  if (holders > 0) {
    throw new ApiError(
      `${holders} ${holders === 1 ? "person holds" : "people hold"} this role. Take it off them first.`,
      422,
    );
  }
  await repo.softDeleteRole(id, user.id);
  clearAccessCache();
  await logActivity({
    actorId: user.id,
    model: "Role",
    modelId: id,
    action: "deleted",
    changes: { name: existing.name },
  });
}

/* --------------------------- giving staff a role --------------------------- */

/**
 * A written role does not change a role it holds itself — that would be a way
 * to give itself more. Asked by the portal and the app alike.
 */
export async function holdsRole(
  user: AuthUser,
  roleId: number,
): Promise<boolean> {
  if (user.role !== ROLE.CUSTOM) return false;
  const held = await staffRoleOf(user.id);
  return held?.id === roleId;
}

/** Written roles, for the staff form's picker. Built-in Staff is the default. */
export async function assignableRoles(): Promise<
  { id: number; name: string }[]
> {
  return (await repo.listRoles())
    .filter((role) => !role.is_system)
    .map((role) => ({ id: Number(role.id), name: role.name }));
}

/** The written role a member of staff holds, if any. */
export async function staffRoleOf(
  userId: number,
): Promise<{ id: number; name: string } | null> {
  const held = await repo.currentAssignment(userId);
  if (!held) return null;
  const role = await repo.findRole(Number(held.role_id));
  return role ? { id: Number(role.id), name: role.name } : null;
}

/**
 * Checks a staff role choice before anything is saved. `0` is built-in Staff.
 */
export async function checkStaffRole(roleId: number): Promise<string | null> {
  if (roleId === 0) return null;
  const role = await repo.findRole(roleId);
  if (!role) return "That role no longer exists.";
  if (role.is_system) return "Choose a role written on the Roles page.";
  return null;
}

/**
 * Puts a member of staff under a written role, or back on built-in Staff.
 *
 * Only staff accounts change here: a School Admin stays one, and a parent
 * account is never turned into staff by this form. `users.role` follows —
 * Custom under a written role, Teacher otherwise — so the old dashboard, which
 * does not know Custom, keeps them out, and their next request asks them to
 * sign in again under the new role.
 */
export async function setStaffRole(input: {
  teacherId: number;
  userId: number;
  currentRole: number | null;
  roleId: number;
  actorId: number;
}): Promise<void> {
  if (input.currentRole !== ROLE.TEACHER && input.currentRole !== ROLE.CUSTOM) {
    if (input.roleId === 0) return;
    throw new ApiError("Only staff accounts can be given a role.", 422);
  }
  const problem = await checkStaffRole(input.roleId);
  if (problem) throw new ApiError(problem, 422);

  const before = await staffRoleOf(input.userId);
  const beforeId = input.currentRole === ROLE.CUSTOM ? (before?.id ?? 0) : 0;
  if (beforeId === input.roleId) return;

  await repo.setUserRole(
    input.userId,
    input.roleId === 0 ? null : input.roleId,
    input.roleId === 0 ? ROLE.TEACHER : ROLE.CUSTOM,
    input.actorId,
  );
  clearAccessCache();
  const after = input.roleId === 0 ? null : await repo.findRole(input.roleId);
  await logActivity({
    actorId: input.actorId,
    model: "Teacher",
    modelId: input.teacherId,
    action: "updated",
    changes: {
      fields: auditDiff(
        { role: beforeId === 0 ? "Staff" : (before?.name ?? "Staff") },
        { role: after?.name ?? "Staff" },
      ),
    },
  });
}
