import "server-only";

/**
 * Staff assigned to a student by name (`kid_staff_assignments`).
 *
 * The other side of a role's "Students assigned to them" scope. A row is never
 * erased: taking someone off a child marks it, so the history stays.
 */
import { db } from "@/server/db";

const live = { deleted_at: null } as const;

/** The children assigned to this login. */
export async function assignedKidIds(userId: number): Promise<number[]> {
  const rows = await db.kid_staff_assignments.findMany({
    where: { user_id: BigInt(userId), ...live },
    select: { kid_id: true },
  });
  return [...new Set(rows.map((r) => Number(r.kid_id)))];
}

/** The logins assigned to this child. */
export async function assignedUserIds(kidId: number): Promise<number[]> {
  const rows = await db.kid_staff_assignments.findMany({
    where: { kid_id: BigInt(kidId), ...live },
    select: { user_id: true },
  });
  return [...new Set(rows.map((r) => Number(r.user_id)))];
}

/** Staff records for these logins, in name order — removed staff left out. */
export function staffByUserIds(userIds: number[]) {
  if (userIds.length === 0) return Promise.resolve([]);
  return db.teachers.findMany({
    where: { user_id: { in: userIds }, ...live },
    select: {
      id: true,
      user_id: true,
      name: true,
      designation: true,
      image: true,
    },
    orderBy: { name: "asc" },
  });
}

/** Children by id, in name order — removed children left out. */
export function kidsByIds(kidIds: number[]) {
  if (kidIds.length === 0) return Promise.resolve([]);
  return db.kids.findMany({
    where: { id: { in: kidIds.map((n) => BigInt(n)) }, ...live },
    select: { id: true, name: true, image: true, status: true },
    orderBy: { name: "asc" },
  });
}

/** The logins behind these live staff records; records without one are dropped. */
export async function userIdsOfTeachers(
  teacherIds: number[],
): Promise<number[]> {
  if (teacherIds.length === 0) return [];
  const rows = await db.teachers.findMany({
    where: {
      id: { in: teacherIds.map((n) => BigInt(n)) },
      user_id: { not: null },
      ...live,
    },
    select: { user_id: true },
  });
  return [...new Set(rows.map((r) => Number(r.user_id)))];
}

/** Of these ids, the ones that are live children. */
export async function existingKidIds(kidIds: number[]): Promise<number[]> {
  return (await kidsByIds(kidIds)).map((k) => Number(k.id));
}

/**
 * Make the live rows for one side match `wanted`.
 *
 * Rows that are no longer wanted are marked removed; new ones are added. Rows
 * that stay are left as they are, so their dates still say when they began.
 */
async function reconcile(
  side: { kid_id: bigint } | { user_id: bigint },
  current: number[],
  wanted: number[],
  toRow: (other: number) => { kid_id: bigint; user_id: bigint },
  otherKey: "kid_id" | "user_id",
  actorId: number,
): Promise<{ added: number[]; removed: number[] }> {
  const added = wanted.filter((id) => !current.includes(id));
  const removed = current.filter((id) => !wanted.includes(id));
  const now = new Date();
  await db.$transaction(async (tx) => {
    if (removed.length > 0) {
      await tx.kid_staff_assignments.updateMany({
        where: {
          ...side,
          [otherKey]: { in: removed.map((n) => BigInt(n)) },
          ...live,
        },
        data: { deleted_at: now, deleted_by: BigInt(actorId), updated_at: now },
      });
    }
    if (added.length > 0) {
      await tx.kid_staff_assignments.createMany({
        data: added.map((id) => ({
          ...toRow(id),
          assigned_by: BigInt(actorId),
          created_at: now,
          updated_at: now,
        })),
      });
    }
  });
  return { added, removed };
}

/** Set the staff assigned to a child. */
export async function setKidStaff(
  kidId: number,
  userIds: number[],
  actorId: number,
) {
  return reconcile(
    { kid_id: BigInt(kidId) },
    await assignedUserIds(kidId),
    userIds,
    (userId) => ({ kid_id: BigInt(kidId), user_id: BigInt(userId) }),
    "user_id",
    actorId,
  );
}

/** Set the children assigned to a member of staff. */
export async function setStaffKids(
  userId: number,
  kidIds: number[],
  actorId: number,
) {
  return reconcile(
    { user_id: BigInt(userId) },
    await assignedKidIds(userId),
    kidIds,
    (kidId) => ({ kid_id: BigInt(kidId), user_id: BigInt(userId) }),
    "kid_id",
    actorId,
  );
}

/** Every member of staff with a login, for the picker — by their record's id. */
export async function staffOptions(): Promise<
  { id: number; name: string | null }[]
> {
  const rows = await db.teachers.findMany({
    where: { user_id: { not: null }, ...live },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return rows.map((r) => ({ id: Number(r.id), name: r.name }));
}

/** Every enrolled child, for the picker. */
export async function kidOptions(): Promise<
  { id: number; name: string | null }[]
> {
  const rows = await db.kids.findMany({
    where: live,
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return rows.map((r) => ({ id: Number(r.id), name: r.name }));
}
