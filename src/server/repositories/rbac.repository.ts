import "server-only";

/**
 * Roles as records: the role, its level per screen, and who holds it.
 *
 * Every read leaves out soft-deleted rows. A role is never erased — the log and
 * the people who once held it still point at it.
 */
import { db } from "@/server/db";

export type RoleRow = Awaited<ReturnType<typeof listRoles>>[number];

/* A role is written as one row per module — thirty of them — so its
   transaction is given longer than Prisma's five seconds. */
const ROLE_TX = { timeout: 15_000 };

export async function listRoles() {
  return db.rbac_roles.findMany({
    where: { deleted_at: null },
    orderBy: [{ is_system: "desc" }, { id: "asc" }],
  });
}

export async function findRole(id: number) {
  return db.rbac_roles.findFirst({
    where: { id: BigInt(id), deleted_at: null },
  });
}

/** A live role with this name, other than `exceptId` — names are unique. */
export async function findRoleByName(name: string, exceptId?: number) {
  return db.rbac_roles.findFirst({
    where: {
      name,
      deleted_at: null,
      ...(exceptId ? { NOT: { id: BigInt(exceptId) } } : {}),
    },
  });
}

/** The built-in role a `users.role` number stands for. */
export async function findSystemRoleForLegacy(legacyRole: number) {
  return db.rbac_roles.findFirst({
    where: { legacy_role: legacyRole, is_system: true, deleted_at: null },
  });
}

export async function accessForRoles(roleIds: number[]) {
  if (roleIds.length === 0) return [];
  return db.rbac_role_access.findMany({
    where: { role_id: { in: roleIds.map((id) => BigInt(id)) } },
  });
}

/** People holding each role today, by role id. */
export async function holderCounts(): Promise<Map<number, number>> {
  const today = new Date();
  const rows = await db.rbac_user_roles.groupBy({
    by: ["role_id"],
    _count: { _all: true },
    where: {
      deleted_at: null,
      OR: [{ ends_on: null }, { ends_on: { gte: today } }],
    },
  });
  return new Map(rows.map((row) => [Number(row.role_id), row._count._all]));
}

/** Roles assigned to a person by hand that are in force on `on`. */
export async function activeRoleIdsForUser(
  userId: number,
  on: Date,
): Promise<number[]> {
  const rows = await db.rbac_user_roles.findMany({
    where: {
      user_id: BigInt(userId),
      deleted_at: null,
      AND: [
        { OR: [{ starts_on: null }, { starts_on: { lte: on } }] },
        { OR: [{ ends_on: null }, { ends_on: { gte: on } }] },
      ],
    },
    select: { role_id: true },
  });
  return rows.map((row) => Number(row.role_id));
}

/**
 * When roles or who holds them last changed, in milliseconds — 0 if never.
 *
 * Every write here touches `updated_at` on a role or an assignment (a level is
 * written in the same transaction as its role), so this moves whenever access
 * could have. The cache compares it rather than waiting out a timer.
 */
export async function accessStamp(): Promise<number> {
  const [roles, held] = await Promise.all([
    db.rbac_roles.aggregate({ _max: { updated_at: true } }),
    db.rbac_user_roles.aggregate({ _max: { updated_at: true } }),
  ]);
  return Math.max(
    roles._max.updated_at?.getTime() ?? 0,
    held._max.updated_at?.getTime() ?? 0,
  );
}

export interface RoleWrite {
  name: string;
  description: string | null;
  scope: string;
  access: { module: string; level: string }[];
}

export async function createRole(
  data: RoleWrite,
  actorId: number,
): Promise<number> {
  const now = new Date();
  return db.$transaction(async (tx) => {
    const role = await tx.rbac_roles.create({
      data: {
        name: data.name,
        description: data.description,
        scope: data.scope,
        is_system: false,
        created_by: BigInt(actorId),
        updated_by: BigInt(actorId),
        created_at: now,
        updated_at: now,
      },
    });
    if (data.access.length > 0) {
      await tx.rbac_role_access.createMany({
        data: data.access.map((row) => ({ role_id: role.id, ...row })),
      });
    }
    return Number(role.id);
  }, ROLE_TX);
}

/**
 * Rewrites the role and its access list — the form sends every module.
 *
 * Each row is set in place rather than the list being cleared and written
 * again: a level taken away becomes "none", so no row is ever erased.
 */
export async function updateRole(
  id: number,
  data: RoleWrite,
  actorId: number,
): Promise<void> {
  await db.$transaction(async (tx) => {
    await tx.rbac_roles.update({
      where: { id: BigInt(id) },
      data: {
        name: data.name,
        description: data.description,
        scope: data.scope,
        updated_by: BigInt(actorId),
        updated_at: new Date(),
      },
    });
    for (const row of data.access) {
      await tx.rbac_role_access.upsert({
        where: {
          role_id_module: { role_id: BigInt(id), module: row.module },
        },
        create: { role_id: BigInt(id), ...row },
        update: { level: row.level },
      });
    }
  }, ROLE_TX);
}

export async function softDeleteRole(
  id: number,
  actorId: number,
): Promise<void> {
  await db.rbac_roles.update({
    where: { id: BigInt(id) },
    data: {
      deleted_at: new Date(),
      deleted_by: BigInt(actorId),
      updated_at: new Date(),
    },
  });
}

/** The written role a person holds today, if any — the staff form's value. */
export async function currentAssignment(userId: number) {
  const today = new Date();
  return db.rbac_user_roles.findFirst({
    where: {
      user_id: BigInt(userId),
      deleted_at: null,
      OR: [{ ends_on: null }, { ends_on: { gte: today } }],
    },
    orderBy: { id: "desc" },
  });
}

/**
 * Gives a person one written role, or none, and sets `users.role` to match.
 *
 * Any role they held is ended (soft-deleted) first, so a person holds one
 * written role at a time from this form. `legacyRole` is what `users.role`
 * becomes: Custom while a written role is held, Teacher when it is taken off.
 */
export async function setUserRole(
  userId: number,
  roleId: number | null,
  legacyRole: number,
  actorId: number,
): Promise<void> {
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.rbac_user_roles.updateMany({
      where: { user_id: BigInt(userId), deleted_at: null },
      data: { deleted_at: now, deleted_by: BigInt(actorId), updated_at: now },
    });
    if (roleId !== null) {
      await tx.rbac_user_roles.create({
        data: {
          user_id: BigInt(userId),
          role_id: BigInt(roleId),
          assigned_by: BigInt(actorId),
          created_at: now,
          updated_at: now,
        },
      });
    }
    await tx.users.update({
      where: { id: BigInt(userId) },
      data: { role: legacyRole, updated_at: now },
    });
  });
}
