import "server-only";

import { db } from "@/server/db";
/**
 * Data access for Direct Messages — the `messages` table (CLAUDE.md §6, Phase 7a). Direct 1:1
 * messages between users; the body lives in MySQL (`messages.message`). `status` 0=unseen,
 * 1=seen. Soft-deleted. Contacts are teachers (by `teachers.user_id`) and parents (active +
 * room-assigned kids, by `kids.user_id`, shown as `guardian_name`).
 */
import type { Prisma } from "@/generated/prisma/client";

export interface ContactRow {
  user_id: number;
  name: string | null;
  image: string | null;
  role: number | null;
}

/**
 * Which of these users can still be written to.
 *
 * Firestore chat documents keep the names of everyone who was ever in them, so a
 * staff member deleted since still turns up in the contact list through an old
 * chat. A user counts only while their account is live and, if they were staff,
 * a staff record of theirs is too — staff removed under the old app have the
 * `teachers` row deleted but the `users` row left behind.
 */
export async function liveUserIds(userIds: number[]): Promise<Set<number>> {
  if (userIds.length === 0) return new Set();
  const ids = userIds.map((n) => BigInt(n));
  const [users, teachers] = await Promise.all([
    db.users.findMany({
      where: { id: { in: ids }, deleted_at: null },
      select: { id: true },
    }),
    db.teachers.findMany({
      where: { user_id: { in: userIds } },
      select: { user_id: true, deleted_at: true },
    }),
  ]);
  const staff = new Set<number>();
  const liveStaff = new Set<number>();
  for (const t of teachers) {
    if (t.user_id == null) continue;
    staff.add(Number(t.user_id));
    if (t.deleted_at == null) liveStaff.add(Number(t.user_id));
  }
  return new Set(
    users
      .map((u) => Number(u.id))
      .filter((id) => !staff.has(id) || liveStaff.has(id)),
  );
}

/** Teachers as message contacts (joined to their user account for the role). */
export async function teacherContacts(): Promise<ContactRow[]> {
  const rows = await db.teachers.findMany({
    where: { deleted_at: null, user_id: { not: null } },
    select: { user_id: true, name: true, image: true },
    orderBy: { name: "asc" },
  });
  const userIds = rows
    .map((r) => r.user_id)
    .filter((n): n is number => n != null);
  const [roleMap, liveUsers] = await Promise.all([
    rolesByUserIds(userIds),
    // A teacher whose login was removed cannot be written to — opening them
    // answers "account removed" — so they are not offered.
    db.users.findMany({
      where: { id: { in: userIds.map((n) => BigInt(n)) }, deleted_at: null },
      select: { id: true },
    }),
  ]);
  const live = new Set(liveUsers.map((u) => Number(u.id)));
  return rows
    .filter((r) => r.user_id != null && live.has(Number(r.user_id)))
    .map((r) => ({
      user_id: Number(r.user_id),
      name: r.name,
      image: r.image,
      role: roleMap.get(Number(r.user_id)) ?? null,
    }));
}

/** Parents of active + room-assigned kids (legacy `Kid::activeAssigned`), keyed by kids.user_id. */
export async function parentContacts(): Promise<ContactRow[]> {
  const assigned = await db.room_kids.findMany({
    where: { deleted_at: null },
    select: { user_id: true },
  });
  const kidIds = [
    ...new Set(
      assigned.map((r) => Number(r.user_id)).filter((n) => Number.isFinite(n)),
    ),
  ];
  if (kidIds.length === 0) return [];
  const kids = await db.kids.findMany({
    where: {
      id: { in: kidIds.map((n) => BigInt(n)) },
      status: 1,
      deleted_at: null,
      user_id: { not: null },
    },
    select: { user_id: true, guardian_name: true, image: true },
  });
  const userIds = kids
    .map((k) => Number(k.user_id))
    .filter((n) => Number.isFinite(n) && n > 0);
  const roleMap = await rolesByUserIds(userIds);
  const seen = new Set<number>();
  const out: ContactRow[] = [];
  for (const k of kids) {
    const uid = Number(k.user_id);
    if (!Number.isFinite(uid) || uid <= 0 || seen.has(uid)) continue;
    seen.add(uid);
    out.push({
      user_id: uid,
      name: k.guardian_name,
      image: k.image,
      role: roleMap.get(uid) ?? null,
    });
  }
  return out;
}

/** School Admins (role 5) as contacts, deduped by email (legacy `MIN(id) … groupBy(email)`). */
export async function adminContacts(): Promise<ContactRow[]> {
  const rows = await db.users.findMany({
    where: { role: 5, deleted_at: null },
    select: { id: true, name: true, image: true, email: true },
    orderBy: { id: "asc" },
  });
  const seen = new Set<string>();
  const out: ContactRow[] = [];
  for (const r of rows) {
    const key = r.email ?? `id:${r.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      user_id: Number(r.id),
      name: r.name,
      image: r.image,
      role: 5,
    });
  }
  return out;
}

async function rolesByUserIds(ids: number[]): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  if (ids.length === 0) return map;
  const rows = await db.users.findMany({
    where: { id: { in: ids.map((n) => BigInt(n)) } },
    select: { id: true, role: true },
  });
  for (const r of rows) if (r.role != null) map.set(Number(r.id), r.role);
  return map;
}

/** Every message the user is part of — for building per-contact last-message + unseen counts. */
export function messagesInvolving(authId: number) {
  return db.messages.findMany({
    where: {
      deleted_at: null,
      OR: [{ sender_id: BigInt(authId) }, { receiver_id: BigInt(authId) }],
    },
    select: {
      sender_id: true,
      receiver_id: true,
      message: true,
      file_name: true,
      status: true,
      created_at: true,
    },
    orderBy: { created_at: "desc" },
  });
}

/** The thread between two users, oldest-first. */
export function threadMessages(authId: number, otherId: number) {
  return db.messages.findMany({
    where: {
      deleted_at: null,
      OR: [
        { sender_id: BigInt(authId), receiver_id: BigInt(otherId) },
        { sender_id: BigInt(otherId), receiver_id: BigInt(authId) },
      ],
    },
    orderBy: { created_at: "asc" },
  });
}

export async function createMessage(data: Prisma.messagesUncheckedCreateInput) {
  const row = await db.messages.create({ data });
  return row;
}

/** Mark messages from `fromUserId` to the auth user as seen (legacy `seenStatus`). */
export function markThreadSeen(authId: number, fromUserId: number) {
  return db.messages.updateMany({
    where: {
      receiver_id: BigInt(authId),
      sender_id: BigInt(fromUserId),
      status: 0,
    },
    data: { status: 1, updated_at: new Date() },
  });
}

export async function usersByIds(
  ids: number[],
): Promise<
  Map<
    number,
    { name: string | null; image: string | null; role: number | null }
  >
> {
  const map = new Map<
    number,
    { name: string | null; image: string | null; role: number | null }
  >();
  if (ids.length === 0) return map;
  const rows = await db.users.findMany({
    where: { id: { in: ids.map((n) => BigInt(n)) } },
    select: { id: true, name: true, image: true, role: true },
  });
  for (const r of rows)
    map.set(Number(r.id), { name: r.name, image: r.image, role: r.role });
  return map;
}

export function findUser(id: number) {
  return db.users.findFirst({
    where: { id: BigInt(id) },
    select: { id: true, name: true, image: true, role: true },
  });
}

/** Distinct school-admin (role 5) user ids, deduped by email (legacy `MIN(id) … groupBy(email)`). */
export async function schoolAdminUserIds(): Promise<number[]> {
  const rows = await db.users.findMany({
    where: { role: 5, deleted_at: null },
    select: { id: true, email: true },
    orderBy: { id: "asc" },
  });
  const seen = new Set<string>();
  const ids: number[] = [];
  for (const r of rows) {
    const key = r.email ?? `id:${r.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    ids.push(Number(r.id));
  }
  return ids;
}

/** Participant objects for a new Firestore chat doc's `users` array (legacy shape). */
export async function usersForChat(ids: number[]) {
  if (ids.length === 0) return [];
  const rows = await db.users.findMany({
    where: { id: { in: ids.map((n) => BigInt(n)) } },
    select: { id: true, name: true, email: true, role: true, image: true },
  });
  return rows.map((r) => ({
    id: Number(r.id),
    name: r.name,
    email: r.email,
    role: r.role,
    image: r.image,
  }));
}
