import "server-only";

import { db } from "@/server/db";
/**
 * Data access for the `users` table — focused on the *linked account* that staff and
 * parents own (login credentials, contact info). Feature services use this to create and
 * keep the linked `users` row in sync (CLAUDE.md §5/§6). Auth lookups for login live in
 * `features/auth/services/auth.service`.
 */
import type { Prisma } from "@/generated/prisma/client";

export function findActiveUserByEmail(email: string) {
  return db.users.findFirst({ where: { email, deleted_at: null } });
}

export function findActiveUserByPhone(phone: string) {
  return db.users.findFirst({ where: { phone, deleted_at: null } });
}

/**
 * Whether a phone number already belongs to a physician (`kid_physicians`) —
 * used to keep a new staff contact number distinct from theirs (legacy parity).
 * Compares on the raw stored value.
 *
 * It used to read the guardian rows (`kid_second_parents`) as well, and that is
 * exactly what stopped the office adding a member of staff whose own child is on
 * the roll: the number was "already used by a parent" because the parent was the
 * same person. A physician is somebody else, so that half stays.
 */
export async function phoneUsedByPhysician(phone: string): Promise<boolean> {
  if (!phone) return false;
  const physician = await db.kid_physicians.findFirst({
    where: { phone, deleted_at: null },
    select: { id: true },
  });
  return Boolean(physician);
}

/** Whether an email is already used by a physician (`kid_physicians`). */
export async function emailUsedByPhysician(email: string): Promise<boolean> {
  if (!email) return false;
  const physician = await db.kid_physicians.findFirst({
    where: { email, deleted_at: null },
    select: { id: true },
  });
  return Boolean(physician);
}

export async function createUser(data: Prisma.usersUncheckedCreateInput) {
  const user = await db.users.create({ data, select: { id: true } });
  return Number(user.id);
}

export function updateUser(id: number, data: Prisma.usersUncheckedUpdateInput) {
  return db.users.update({ where: { id: BigInt(id) }, data });
}

/**
 * Give an account the number it has none of.
 *
 * Signing in is by phone, so an account with no number can never be opened —
 * the first form that brings one fills it in. An account that already holds a
 * number keeps it, which is why the condition sits in the `where` rather than
 * in the caller: a second child's enrolment is not where somebody's sign-in
 * gets quietly changed.
 */
export async function fillInMissingPhone(
  id: number,
  phone: string,
): Promise<void> {
  if (!phone) return;
  await db.users.updateMany({
    where: { id: BigInt(id), OR: [{ phone: null }, { phone: "" }] },
    data: { phone },
  });
}

/** Map of userId → contact info, for hydrating list rows that reference `user_id`. */
export async function userContactMap(
  ids: number[],
): Promise<Map<number, { email: string | null; phone: string | null }>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const rows = await db.users.findMany({
    where: { id: { in: unique.map((i) => BigInt(i)) } },
    select: { id: true, email: true, phone: true },
  });
  return new Map(
    rows.map((u) => [Number(u.id), { email: u.email, phone: u.phone }]),
  );
}

/**
 * Whether an account is still open, and as what.
 *
 * A Bearer token lives for thirty days and carries the user inside it, so
 * without this an account closed on Monday keeps working until the token runs
 * out. One lookup by primary key, on every API call — the same trade the
 * legacy app makes, and the only way "deleted" means deleted straight away.
 *
 * The role comes back with it, so a token signed before somebody's role
 * changed is not honoured either.
 */
export async function activeUserRole(
  id: number,
): Promise<{ role: number | null } | null> {
  return db.users.findFirst({
    where: { id: BigInt(id), deleted_at: null },
    select: { role: true },
  });
}
