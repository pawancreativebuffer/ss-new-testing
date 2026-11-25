import "server-only";

import { ROLE } from "@/config/constants";
import { db } from "@/server/db";
import { allParentUserIdsForKid } from "@/server/repositories/recipients.repository";
import {
  currentRoster,
  type Roster,
} from "@/features/messaging/lib/group-roster";
/**
 * Data access for per-kid Group Conversations — `conversation_group` + `group_member` +
 * `conversations` (CLAUDE.md §6, Phase 7b). A group exists per (kid, group_type): School (1) or
 * Office (2). Members are School Admins (role 5), the kid's parents (`kid_second_parents`, role 7),
 * and — for School groups — the teachers of the kid's full-time room (role 2). The `group_uuid`
 * maps to the Firestore group chat; a parent's private chat maps to `conversations.conversation_id`.
 */
import type { Prisma } from "@/generated/prisma/client";

import { skipTake, type PageParams } from "./_shared";

/* --------------------------------- group ----------------------------------- */

export function findGroup(kidId: number, groupType: number) {
  return db.conversation_group.findFirst({
    where: { kid_id: BigInt(kidId), group_type: groupType, deleted_at: null },
  });
}

export async function createGroup(
  kidId: number,
  groupType: number,
  uuid: string,
  createdBy: number,
) {
  const now = new Date();
  return db.conversation_group.create({
    data: {
      kid_id: BigInt(kidId),
      group_type: groupType,
      group_uuid: uuid,
      created_by: BigInt(createdBy),
      created_at: now,
      updated_at: now,
    },
  });
}

export async function existingMemberUserIds(
  groupId: number,
): Promise<Set<number>> {
  const rows = await db.group_member.findMany({
    where: { group_id: BigInt(groupId), deleted_at: null },
    select: { user_id: true },
  });
  return new Set(rows.map((r) => Number(r.user_id)).filter(Boolean));
}

export function addGroupMembers(rows: Prisma.group_memberCreateManyInput[]) {
  if (rows.length === 0) return;
  return db.group_member.createMany({ data: rows });
}

/* ------------------------------- membership -------------------------------- */

export interface PersonRow {
  id: number;
  name: string | null;
  image: string | null;
  role: number | null;
}

/** School Admins (role 5), deduped by email (legacy `MIN(id) … groupBy(email)`). */
export async function adminUsers(): Promise<PersonRow[]> {
  const rows = await db.users.findMany({
    where: { role: 5, deleted_at: null },
    select: { id: true, name: true, image: true, role: true, email: true },
    orderBy: { id: "asc" },
  });
  const seen = new Set<string>();
  const out: PersonRow[] = [];
  for (const r of rows) {
    const key = r.email ?? `id:${r.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: Number(r.id),
      name: r.name,
      image: r.image,
      role: r.role,
    });
  }
  return out;
}

/** The kid's parents (`kid_second_parents`) resolved against their user accounts. */
export async function parentsForKid(kidId: number): Promise<PersonRow[]> {
  const links = await db.kid_second_parents.findMany({
    where: { kid_id: BigInt(kidId), deleted_at: null },
    select: { user_id: true, name: true },
  });
  const userIds = links
    .map((l) => Number(l.user_id))
    .filter((n) => Number.isFinite(n) && n > 0);
  const users = await db.users.findMany({
    where: { id: { in: userIds.map((n) => BigInt(n)) } },
    select: { id: true, name: true, image: true, role: true },
  });
  const byId = new Map(users.map((u) => [Number(u.id), u]));
  const out: PersonRow[] = [];
  const seen = new Set<number>();
  for (const l of links) {
    const uid = Number(l.user_id);
    if (!Number.isFinite(uid) || uid <= 0 || seen.has(uid)) continue;
    seen.add(uid);
    const u = byId.get(uid);
    out.push({
      id: uid,
      name: l.name ?? u?.name ?? null,
      image: u?.image ?? null,
      role: u?.role ?? 7,
    });
  }
  return out;
}

/**
 * Every teacher of every room this child is in — School groups only.
 *
 * It used to be the full-time room alone, which left the child's therapy or
 * part-time teacher out of the chat about them. They could still open it — a
 * teacher's reach is all their rooms' children — and write, and the family
 * would read it; they simply were not in the room, so nothing ever came back to
 * them. A person who can be written to is a member of the conversation.
 */
export async function roomTeachersForKid(kidId: number): Promise<PersonRow[]> {
  const links = await db.room_kids.findMany({
    where: { user_id: BigInt(kidId), deleted_at: null },
    select: { room_id: true },
  });
  const roomIds = [
    ...new Set(
      links
        .map((l) => (l.room_id == null ? null : l.room_id))
        .filter((id): id is bigint => id != null),
    ),
  ];
  if (roomIds.length === 0) return [];

  const teacherLinks = await db.room_teachers.findMany({
    where: { room_id: { in: roomIds }, deleted_at: null },
    select: { user_id: true },
  });
  // room_teachers.user_id = teachers.id → resolve to the teacher's user account.
  const teacherIds = teacherLinks
    .map((t) => Number(t.user_id))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (teacherIds.length === 0) return [];
  const teachers = await db.teachers.findMany({
    where: { id: { in: teacherIds.map((n) => BigInt(n)) }, deleted_at: null },
    select: { user_id: true, name: true, image: true },
  });
  const out: PersonRow[] = [];
  const seen = new Set<number>();
  for (const t of teachers) {
    const uid = Number(t.user_id);
    if (!Number.isFinite(uid) || uid <= 0 || seen.has(uid)) continue;
    seen.add(uid);
    out.push({ id: uid, name: t.name, image: t.image, role: 2 });
  }
  return out;
}

/* ------------------------------ conversations ------------------------------ */

export function privateConversations(groupId: number) {
  return db.conversations.findMany({
    where: {
      group_id: BigInt(groupId),
      parent_id: { not: null },
      deleted_at: null,
    },
    select: {
      id: true,
      conversation_id: true,
      parent_id: true,
      admin_id: true,
    },
  });
}

/**
 * Every private conversation of a set of kids, in one query.
 *
 * The chat list needs these to fold a private thread's activity into the
 * student's row: the private chats are tabs inside that row, so a message in one
 * of them has to light the row itself. Per-kid queries would mean one round trip
 * per student.
 */
export async function privateConversationsForKids(
  kidIds: number[],
  groupType: number,
): Promise<{ kid_id: number; conversation_id: string; parent_id: number }[]> {
  if (kidIds.length === 0) return [];
  const groups = await db.conversation_group.findMany({
    where: {
      kid_id: { in: kidIds.map((n) => BigInt(n)) },
      group_type: groupType,
      deleted_at: null,
    },
    select: { id: true, kid_id: true },
  });
  if (groups.length === 0) return [];

  const kidByGroup = new Map(
    groups
      .filter((g) => g.kid_id != null)
      .map((g) => [Number(g.id), Number(g.kid_id)]),
  );

  const rows = await db.conversations.findMany({
    where: {
      group_id: { in: groups.map((g) => BigInt(g.id)) },
      parent_id: { not: null },
      deleted_at: null,
    },
    select: { group_id: true, conversation_id: true, parent_id: true },
  });

  /*
   * Only the threads of a child's current parents.
   *
   * A parent unlinked from the child keeps their conversation row, and its
   * unread count went on lighting the child's row in the school's list — a
   * thread that has no tab any more, so opening the row could never clear it.
   * Two reads for the whole page, rather than one per child.
   */
  const parentRows = rows.filter((r) => r.parent_id != null);
  const parentIds = [...new Set(parentRows.map((r) => r.parent_id as bigint))];
  const [primary, seconds] = parentIds.length
    ? await Promise.all([
        db.kid_parents.findMany({
          where: {
            kid_id: { in: kidIds.map((n) => BigInt(n)) },
            parent_user_id: { in: parentIds },
            deleted_at: null,
          },
          select: { kid_id: true, parent_user_id: true },
        }),
        db.kid_second_parents.findMany({
          where: {
            kid_id: { in: kidIds.map((n) => BigInt(n)) },
            user_id: { in: parentIds },
            deleted_at: null,
          },
          select: { kid_id: true, user_id: true },
        }),
      ])
    : [[], []];
  const linked = new Set([
    ...primary.map((l) => `${Number(l.kid_id)}:${Number(l.parent_user_id)}`),
    ...seconds.map((l) => `${Number(l.kid_id)}:${Number(l.user_id)}`),
  ]);

  const out: { kid_id: number; conversation_id: string; parent_id: number }[] =
    [];
  for (const r of rows) {
    const kidId = kidByGroup.get(Number(r.group_id));
    if (
      kidId != null &&
      r.conversation_id &&
      r.parent_id != null &&
      linked.has(`${kidId}:${Number(r.parent_id)}`)
    ) {
      out.push({
        kid_id: kidId,
        conversation_id: r.conversation_id,
        parent_id: Number(r.parent_id),
      });
    }
  }
  return out;
}

/** Map of parent user_id → conversation type (0 public, 1 private) for a group's role-7 members. */
export async function parentTypes(
  groupId: number,
): Promise<Map<number, number>> {
  const rows = await db.group_member.findMany({
    where: { group_id: BigInt(groupId), role: BigInt(7), deleted_at: null },
    select: { user_id: true, type: true },
  });
  const map = new Map<number, number>();
  for (const r of rows)
    if (r.user_id != null) map.set(Number(r.user_id), r.type);
  return map;
}

export function parentMembers(groupId: number, parentId: number) {
  return db.group_member.findMany({
    where: {
      group_id: BigInt(groupId),
      role: BigInt(7),
      user_id: BigInt(parentId),
      deleted_at: null,
    },
  });
}

export function setMemberType(groupId: number, parentId: number, type: number) {
  return db.group_member.updateMany({
    where: {
      group_id: BigInt(groupId),
      role: BigInt(7),
      user_id: BigInt(parentId),
      deleted_at: null,
    },
    data: { type, updated_at: new Date() },
  });
}

export function findConversation(
  groupId: number,
  parentId: number,
  adminId: number | null,
) {
  return db.conversations.findFirst({
    where: {
      group_id: BigInt(groupId),
      parent_id: BigInt(parentId),
      ...(adminId ? { admin_id: BigInt(adminId) } : {}),
    },
  });
}

export async function createConversation(
  groupId: number,
  parentId: number,
  adminId: number | null,
  uuid: string,
) {
  const now = new Date();
  return db.conversations.create({
    data: {
      group_id: BigInt(groupId),
      parent_id: BigInt(parentId),
      admin_id: adminId ? BigInt(adminId) : null,
      conversation_id: uuid,
      created_at: now,
      updated_at: now,
    },
  });
}

export function restoreConversation(id: number) {
  return db.conversations.update({
    where: { id },
    data: { deleted_at: null, updated_at: new Date() },
  });
}

export function softDeleteConversation(
  groupId: number,
  parentId: number,
  adminId: number | null,
) {
  return db.conversations.updateMany({
    where: {
      group_id: BigInt(groupId),
      parent_id: BigInt(parentId),
      ...(adminId ? { admin_id: BigInt(adminId) } : {}),
      deleted_at: null,
    },
    data: { deleted_at: new Date() },
  });
}

/* -------------------------------- students --------------------------------- */

/**
 * Active + room-assigned kid ids (legacy `Kid::activeAssigned()`), optionally restricted to a
 * teacher's room scope. Used by the broadcast "All" target and the activity-ordered contact list.
 */
export async function activeAssignedKidIds(
  restrictKidIds?: number[],
): Promise<number[]> {
  const assigned = await db.room_kids.findMany({
    where: { deleted_at: null },
    select: { user_id: true },
  });
  let kidIds = [
    ...new Set(
      assigned.map((r) => Number(r.user_id)).filter((n) => Number.isFinite(n)),
    ),
  ];
  if (restrictKidIds) {
    const allow = new Set(restrictKidIds);
    kidIds = kidIds.filter((id) => allow.has(id));
  }
  if (kidIds.length === 0) return [];
  const rows = await db.kids.findMany({
    where: {
      id: { in: kidIds.map((n) => BigInt(n)) },
      status: 1,
      deleted_at: null,
    },
    select: { id: true },
  });
  return rows.map((k) => Number(k.id));
}

/**
 * Active + room-assigned students for the conversations list (legacy `Kid::activeAssigned()`).
 * `restrictKidIds` scopes the roster to a teacher's room students (undefined ⇒ whole school, used
 * by admin). A `null` page returns every matching row (used when the contact list orders by
 * Firestore activity before paginating in memory); otherwise MySQL paginates by name.
 */
export async function listStudents(
  search: string | undefined,
  page: PageParams | null,
  restrictKidIds?: number[],
) {
  const assigned = await db.room_kids.findMany({
    where: { deleted_at: null },
    select: { user_id: true },
  });
  let kidIds = [
    ...new Set(
      assigned.map((r) => Number(r.user_id)).filter((n) => Number.isFinite(n)),
    ),
  ];
  if (restrictKidIds) {
    const allow = new Set(restrictKidIds);
    kidIds = kidIds.filter((id) => allow.has(id));
  }
  if (kidIds.length === 0) return { rows: [], total: 0 };
  const where: Prisma.kidsWhereInput = {
    id: { in: kidIds.map((n) => BigInt(n)) },
    status: 1,
    deleted_at: null,
    ...(search ? { name: { contains: search } } : {}),
  };
  const [rows, total] = await Promise.all([
    db.kids.findMany({
      where,
      select: { id: true, name: true, image: true },
      orderBy: { name: "asc" },
      ...(page ? skipTake(page) : {}),
    }),
    db.kids.count({ where }),
  ]);
  return { rows, total };
}

/** Map kid_id → group_uuid for a chat type (one query for the whole page). */
export async function groupUuidsForKids(
  kidIds: number[],
  groupType: number,
): Promise<Map<number, string>> {
  if (kidIds.length === 0) return new Map();
  const rows = await db.conversation_group.findMany({
    where: {
      kid_id: { in: kidIds.map((n) => BigInt(n)) },
      group_type: groupType,
      deleted_at: null,
    },
    select: { kid_id: true, group_uuid: true },
  });
  const map = new Map<number, string>();
  for (const r of rows) {
    if (r.kid_id != null && r.group_uuid) {
      map.set(Number(r.kid_id), r.group_uuid);
    }
  }
  return map;
}

export function findKid(kidId: number) {
  return db.kids.findFirst({
    where: { id: BigInt(kidId) },
    select: { id: true, name: true, image: true },
  });
}

export function userNames(
  ids: number[],
): Promise<{ id: bigint; name: string | null }[]> {
  return db.users.findMany({
    where: { id: { in: ids.map((n) => BigInt(n)) } },
    select: { id: true, name: true },
  });
}

/**
 * Display role for the contact list's last sender — "Admin" (the office) else
 * "Parent". Role 1 is the legacy Admin, who no longer signs in but wrote some
 * of the messages already on file; they still read as the office's.
 */
export async function userRoleName(userId: number): Promise<string | null> {
  const user = await db.users.findFirst({
    where: { id: BigInt(userId) },
    select: { role: true },
  });
  if (!user) return null;
  return user.role === 5 || user.role === 1 ? "Admin" : "Parent";
}

/** A kid's name — for the chat thread's header. */
export async function findKidName(kidId: number): Promise<string | null> {
  const kid = await db.kids.findFirst({
    where: { id: BigInt(kidId) },
    select: { name: true },
  });
  return kid?.name ?? null;
}

/** One private conversation, looked up by its Firestore document id. */
export function findConversationByUuid(conversationId: string) {
  return db.conversations.findFirst({
    where: { conversation_id: conversationId, deleted_at: null },
    select: {
      id: true,
      group_id: true,
      admin_id: true,
      parent_id: true,
      teacher_id: true,
    },
  });
}

/**
 * A group by its Firestore document id.
 *
 * The chat screens address a classroom or office chat by that uuid alone, so
 * checking whether the caller is in it has to start by finding the group it
 * belongs to.
 */
export function findGroupByUuid(groupUuid: string) {
  return db.conversation_group.findFirst({
    where: { group_uuid: groupUuid, deleted_at: null },
    select: { id: true, kid_id: true, group_type: true, group_uuid: true },
  });
}

/** A group by its id — the way back from a private conversation to the kid. */
export function findGroupById(groupId: number) {
  return db.conversation_group.findFirst({
    where: { id: groupId, deleted_at: null },
    select: { id: true, kid_id: true, group_type: true, group_uuid: true },
  });
}

/**
 * One parent's private conversation, whichever admin opened it.
 *
 * `findConversation` matches on the admin, which gives every admin their own
 * thread — four admins would mean four threads with the same parent. To the
 * parent this should be one private line to the school, so the admin is not
 * considered here at all.
 */
export function findParentConversation(groupId: number, parentId: number) {
  return db.conversations.findFirst({
    where: {
      group_id: BigInt(groupId),
      parent_id: BigInt(parentId),
      deleted_at: null,
    },
    select: { id: true, conversation_id: true },
  });
}

/**
 * Who is in a child's group today — `group_member`, narrowed to the people
 * still entitled to be there.
 *
 * `group_member` is only ever added to, so read on its own it went on sending
 * each message's push, text and all, to teachers the old app had put in an
 * office group and to parents unlinked from the child, and let them open the
 * chat. `currentRoster` holds the rule; this gathers what it needs.
 *
 * The parents come from both tables they live in. `parentsForKid` reads only
 * `kid_second_parents` and is right for what it does (filling a new group);
 * used here it would have dropped every primary parent.
 */
export async function currentGroupRoster(groupId: number): Promise<Roster> {
  const group = await findGroupById(groupId);
  if (!group?.kid_id) return { all: [], staff: [], parents: [] };
  const kidId = Number(group.kid_id);
  const isOffice = Number(group.group_type) === 2;

  const [members, admins, parentIds, teachers] = await Promise.all([
    db.group_member.findMany({
      where: { group_id: BigInt(groupId), deleted_at: null },
      select: { user_id: true },
    }),
    db.users.findMany({
      where: {
        role: { in: [ROLE.SCHOOL_ADMIN] },
        deleted_at: null,
      },
      select: { id: true },
    }),
    allParentUserIdsForKid(kidId),
    isOffice ? Promise.resolve([]) : roomTeachersForKid(kidId),
  ]);

  return currentRoster({
    memberIds: members.map((m) => Number(m.user_id)),
    adminIds: admins.map((a) => Number(a.id)),
    parentIds,
    teacherIds: teachers.map((t) => t.id),
  });
}

/**
 * Everyone in a child's group — parents, admins and the teachers of their rooms.
 *
 * Who a message about this child should reach. The private-conversation lists
 * either side of this one deliberately leave somebody out; this one leaves
 * nobody out, because the group chat is the whole room.
 */
export async function groupMemberUserIds(groupId: number): Promise<number[]> {
  const rows = await db.group_member.findMany({
    where: { group_id: BigInt(groupId), deleted_at: null },
    select: { user_id: true },
  });
  return [...new Set(rows.map((r) => Number(r.user_id)).filter(Boolean))];
}

/** Every parent member of a group (role 7) — for building the tabs. */
export async function parentMemberIds(groupId: number): Promise<number[]> {
  const rows = await db.group_member.findMany({
    where: { group_id: BigInt(groupId), role: BigInt(7), deleted_at: null },
    select: { user_id: true },
  });
  return [...new Set(rows.map((r) => Number(r.user_id)).filter(Boolean))];
}

/**
 * Every member of a group who is not a parent — admins and teachers.
 *
 * These are the people in a private parent conversation, alongside that one
 * parent. So it is not a 1:1: the whole school side stays, only the other
 * parents are excluded — which is the entire point for split families.
 */
export async function staffMemberIds(groupId: number): Promise<number[]> {
  const rows = await db.group_member.findMany({
    where: {
      group_id: BigInt(groupId),
      role: { not: BigInt(7) },
      deleted_at: null,
    },
    select: { user_id: true },
  });
  return [...new Set(rows.map((r) => Number(r.user_id)).filter(Boolean))];
}
