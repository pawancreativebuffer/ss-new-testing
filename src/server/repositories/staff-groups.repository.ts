import "server-only";

import { db } from "@/server/db";
/**
 * Data access for Staff Groups — `staff_groups` + `staff_group_members` (CLAUDE.md §6, Phase 7c).
 * A staff group has a `conversation_id` (UUID → Firestore staff-group chat) and members keyed by
 * role: role "2" members store `teachers.id`, role "5" (admin) members store `users.id`. Both
 * tables are soft-deleted.
 */
import type { Prisma } from "@/generated/prisma/client";

export interface MemberRow {
  staff_group_id: number;
  staff_id: number;
  role: string | null;
}

export function listGroups() {
  return db.staff_groups.findMany({
    where: { deleted_at: null },
    orderBy: { id: "desc" },
    select: { id: true, name: true, conversation_id: true },
  });
}

/**
 * A group by the Firestore document its chat lives in.
 *
 * Same reason as the classroom groups: the chat is addressed by that id, and
 * the members are what says who may open it.
 */
export function findGroupByConversationId(conversationId: string) {
  return db.staff_groups.findFirst({
    where: { conversation_id: conversationId, deleted_at: null },
    select: { id: true, name: true, conversation_id: true },
  });
}

export function findGroup(id: number) {
  return db.staff_groups.findFirst({
    where: { id: BigInt(id), deleted_at: null },
  });
}

export async function createGroup(
  name: string,
  conversationId: string,
): Promise<number> {
  const now = new Date();
  const row = await db.staff_groups.create({
    data: {
      name,
      conversation_id: conversationId,
      created_at: now,
      updated_at: now,
    },
    select: { id: true },
  });
  return Number(row.id);
}

export function updateGroupName(id: number, name: string) {
  return db.staff_groups.update({
    where: { id: BigInt(id) },
    data: { name, updated_at: new Date() },
  });
}

export async function softDeleteGroup(id: number) {
  await db.staff_group_members.updateMany({
    where: { staff_group_id: BigInt(id), deleted_at: null },
    data: { deleted_at: new Date() },
  });
  await db.staff_groups.update({
    where: { id: BigInt(id) },
    data: { deleted_at: new Date() },
  });
}

export async function membersForGroups(
  groupIds: number[],
): Promise<Map<number, MemberRow[]>> {
  const map = new Map<number, MemberRow[]>();
  if (groupIds.length === 0) return map;
  const rows = await db.staff_group_members.findMany({
    where: {
      staff_group_id: { in: groupIds.map((n) => BigInt(n)) },
      deleted_at: null,
    },
    select: { staff_group_id: true, staff_id: true, role: true },
  });
  for (const r of rows) {
    const gid = Number(r.staff_group_id);
    const list = map.get(gid) ?? [];
    list.push({
      staff_group_id: gid,
      staff_id: Number(r.staff_id),
      role: r.role,
    });
    map.set(gid, list);
  }
  return map;
}

/**
 * A staff group's members as user ids — the form a notification can be sent in.
 *
 * The two member roles do not hold ids from the same table: role "5" stores a
 * `users.id`, while role "2" stores a `teachers.id`. Those number spaces
 * overlap, so sending to a teacher member's raw `staff_id` reaches whichever
 * user happens to carry that number — a stranger, not the teacher. The
 * translation belongs here, next to the convention that causes it, rather than
 * in every caller that wants to reach the group.
 */
export async function memberUserIds(groupId: number): Promise<number[]> {
  const members = (await membersForGroups([groupId])).get(groupId) ?? [];
  const adminIds = members.filter((m) => m.role === "5").map((m) => m.staff_id);
  const teacherIds = members
    .filter((m) => m.role !== "5")
    .map((m) => m.staff_id);

  const teacherRows =
    teacherIds.length > 0
      ? await db.teachers.findMany({
          where: {
            id: { in: teacherIds.map((n) => BigInt(n)) },
            deleted_at: null,
          },
          select: { user_id: true },
        })
      : [];
  const teacherUserIds = teacherRows
    .map((r) => r.user_id)
    .filter((n): n is number => n != null && n > 0);

  return [...new Set([...adminIds, ...teacherUserIds])];
}

export function addMembers(rows: Prisma.staff_group_membersCreateManyInput[]) {
  if (rows.length === 0) return;
  return db.staff_group_members.createMany({ data: rows });
}

/** Soft-delete a group's teacher (role 2) members — replaced wholesale on update (legacy). */
export function softDeleteTeacherMembers(groupId: number) {
  return db.staff_group_members.updateMany({
    where: { staff_group_id: BigInt(groupId), role: "2", deleted_at: null },
    data: { deleted_at: new Date() },
  });
}

export function removeMembers(groupId: number, staffIds: number[]) {
  return db.staff_group_members.updateMany({
    where: {
      staff_group_id: BigInt(groupId),
      staff_id: { in: staffIds.map((n) => BigInt(n)) },
      deleted_at: null,
    },
    data: { deleted_at: new Date() },
  });
}

/* -------------------------------- lookups ---------------------------------- */

/** Admin (role 5) user ids, deduped by email (legacy `MIN(id) … groupBy(email)`). */
export async function adminUserIds(): Promise<number[]> {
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

/** Teachers as `{ id (teachers.id), name }` for the member picker. */
export function teacherOptions() {
  return db.teachers.findMany({
    where: { deleted_at: null },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}

export async function teacherNames(
  ids: number[],
): Promise<Map<number, string | null>> {
  const map = new Map<number, string | null>();
  if (ids.length === 0) return map;
  const rows = await db.teachers.findMany({
    where: { id: { in: ids.map((n) => BigInt(n)) } },
    select: { id: true, name: true },
  });
  for (const r of rows) map.set(Number(r.id), r.name);
  return map;
}

export async function userNames(
  ids: number[],
): Promise<Map<number, string | null>> {
  const map = new Map<number, string | null>();
  if (ids.length === 0) return map;
  const rows = await db.users.findMany({
    where: { id: { in: ids.map((n) => BigInt(n)) } },
    select: { id: true, name: true },
  });
  for (const r of rows) map.set(Number(r.id), r.name);
  return map;
}

/** Roles for a set of user ids (to label the contact-list last sender). */
export async function userRoles(
  ids: number[],
): Promise<Map<number, number | null>> {
  const map = new Map<number, number | null>();
  if (ids.length === 0) return map;
  const rows = await db.users.findMany({
    where: { id: { in: ids.map((n) => BigInt(n)) } },
    select: { id: true, role: true },
  });
  for (const r of rows) map.set(Number(r.id), r.role);
  return map;
}
