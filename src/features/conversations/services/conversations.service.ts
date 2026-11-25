import "server-only";

import { randomUUID } from "crypto";

/**
 * Group Conversations business logic (CLAUDE.md §6, Phase 7b). Reproduces the legacy
 * `ConversationGroupController`: opening a kid's School/Office group `firstOrCreate`s the
 * `conversation_group`, auto-adds members (School Admins, parents, and — School only — the kid's
 * room teachers), and returns the roster + private parent conversations. A public/private toggle
 * flips a parent's `group_member.type` and creates/removes the matching `conversations` row.
 * Message bodies live in Firestore (`group_uuid` / `conversation_id`).
 */
import { uploadUrl } from "@/lib/format";
import { sendPushToUsers } from "@/server/firebase/fcm";
import {
  appendChatMessage,
  CHAT_COLLECTION,
  getChatMeta,
  type ChatMeta,
} from "@/server/firebase/firestore";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as repo from "@/server/repositories/conversations.repository";
import { saveUpload, type Uploadable } from "@/server/storage";
import { SCREEN } from "@/features/notifications/lib/notification-screens";
import type { AuthUser } from "@/types";

import type {
  ContactListQuery,
  ConversationTypeInput,
  StudentListQuery,
} from "../schemas";
import type {
  ChatStatus,
  ChatType,
  ConversationContactRow,
  GroupDetail,
  GroupPerson,
  StudentListItem,
} from "../types";

/** Contact-list status from the doc-level read counters (legacy tick logic). */
export function chatStatus(meta: ChatMeta | null, authId: number): ChatStatus {
  if (!meta || !meta.last_message) return "none";
  const count = meta.message_count;
  const myRead = meta.unread_messages[String(authId)] ?? 0;
  if (count - myRead > 0) return "unread";
  const vals = Object.values(meta.unread_messages);
  const seenByAll = vals.length > 0 && vals.every((v) => v === count);
  return seenByAll ? "seen" : "delivered";
}

export async function listStudents(
  query: StudentListQuery,
  restrictKidIds?: number[],
): Promise<PageResult<StudentListItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const { rows, total } = await repo.listStudents(
    query.search,
    page,
    restrictKidIds,
  );
  const items = rows.map((k) => ({
    kid_id: Number(k.id),
    name: k.name,
    image_url: uploadUrl(k.image),
  }));
  return pageResult(items, total, page);
}

function person(p: repo.PersonRow): GroupPerson {
  return { id: p.id, name: p.name, image_url: uploadUrl(p.image) };
}

/**
 * Parent Messaging contact list (legacy `ConversationController@index` + the Firestore-fed table).
 * Returns active+assigned students with their School/Office group's last message, sender, activity
 * and seen status. Message bodies live in Firestore — when it is unconfigured the message/activity
 * columns are simply empty (graceful no-op), the row structure is unchanged.
 */
export async function listContacts(
  query: ContactListQuery,
  authId: number,
  restrictKidIds?: number[],
): Promise<PageResult<ConversationContactRow>> {
  const page = { page: query.page, pageSize: query.pageSize };
  // Fetch the whole roster (page = null): the legacy list orders by Firestore last-message activity
  // (`orderBy("last_message.created_at","desc")`), so we must read every kid's chat metadata before
  // sorting, then paginate in memory — MySQL name-order can't reproduce activity-order.
  const { rows } = await repo.listStudents(query.search, null, restrictKidIds);
  const kidIds = rows.map((k) => Number(k.id));
  const groupType = query.chat_type === "office" ? 2 : 1;
  const uuidByKid = await repo.groupUuidsForKids(kidIds, groupType);
  const collection = CHAT_COLLECTION.group();

  // Read each group chat document's metadata in parallel (skips kids without a group).
  const all = await Promise.all(
    rows.map(async (k): Promise<ConversationContactRow> => {
      const kidId = Number(k.id);
      const groupUuid = uuidByKid.get(kidId) ?? null;
      const meta = groupUuid ? await getChatMeta(collection, groupUuid) : null;
      const last = meta?.last_message ?? null;
      const role =
        last?.sender_id != null
          ? // Admins seed the group as role 5; everyone else in a parent group is a parent.
            await repo.userRoleName(last.sender_id)
          : null;
      return {
        kid_id: kidId,
        group_uuid: groupUuid,
        student_name: k.name,
        student_image_url: uploadUrl(k.image),
        last_message: last?.message ?? (last?.file_url ? "Media File" : null),
        last_sender_name: last?.sender_name ?? null,
        last_sender_role: role,
        last_activity: last?.created_at ?? null,
        status: chatStatus(meta, authId),
        unread_count: meta
          ? Math.max(
              meta.message_count - (meta.unread_messages[String(authId)] ?? 0),
              0,
            )
          : 0,
      };
    }),
  );

  // Legacy order: most recently active conversations first; kids with no messages fall to the
  // bottom (kept in name order for a stable list).
  all.sort((a, b) => {
    if (a.last_activity && b.last_activity) {
      return b.last_activity.localeCompare(a.last_activity);
    }
    if (a.last_activity) return -1;
    if (b.last_activity) return 1;
    return (a.student_name ?? "").localeCompare(b.student_name ?? "");
  });

  const start = (page.page - 1) * page.pageSize;
  const items = all.slice(start, start + page.pageSize);
  return pageResult(items, all.length, page);
}

export interface BroadcastInput {
  chat_type: ChatType;
  /** Selected kid ids, or "all" for every (scoped) active+assigned student (legacy `kid_ids[]`). */
  kid_ids: number[] | "all";
  message: string | null;
  file: Uploadable | null;
}

/**
 * Broadcast a message to one or more students' groups (legacy `ConversationController@
 * sendMessageBroadcast`). For each target kid it ensures the group + roster (via `openGroup`),
 * writes the message to the group's Firestore doc, and pushes FCM to the other members (parents).
 * `restrictKidIds` scopes a teacher to their own room students — both for "all" and to reject
 * out-of-scope ids. Teachers may only broadcast to School groups (group_type 1); Office is
 * School-Admin only, enforced by the caller. Returns how many groups received the message.
 */
export async function broadcastMessage(
  user: AuthUser,
  input: BroadcastInput,
  restrictKidIds?: number[],
): Promise<number> {
  // Resolve the target kid ids (legacy "all" = every active+assigned student, scoped for teachers).
  let kidIds: number[];
  if (input.kid_ids === "all") {
    kidIds = await repo.activeAssignedKidIds(restrictKidIds);
  } else {
    const allowed = restrictKidIds ? new Set(restrictKidIds) : null;
    kidIds = [...new Set(input.kid_ids)].filter(
      (id) => id > 0 && (!allowed || allowed.has(id)),
    );
  }
  if (kidIds.length === 0) return 0;

  // Upload any attachment once and reuse its URL for every group (legacy `storeFileForBroadcasting`).
  let fileUrl: string | null = null;
  if (input.file) {
    const { path } = await saveUpload(input.file, "message");
    fileUrl = uploadUrl(path);
  }

  const collection = CHAT_COLLECTION.group();
  const senderImage = uploadUrl(user.image);
  let sent = 0;

  for (const kidId of kidIds) {
    // Ensure the group + members exist (mirrors the legacy per-kid group/member creation).
    const group = await openGroup(kidId, input.chat_type, user.id);
    if (!group?.group_uuid) continue;

    const id = await appendChatMessage(collection, group.group_uuid, {
      sender_id: user.id,
      sender_name: user.name,
      sender_image_url: senderImage,
      message: input.message,
      file_url: fileUrl,
    });
    if (!id) continue;
    sent += 1;

    // Push to the other group members (parents) — legacy `commonfunctionsendNotification`.
    try {
      /*
       * Today's roster, not the document's memory of everybody who ever
       * opened it. `chatRecipients` reads `unreadMessages` keys off the
       * Firestore document, which is how a broadcast's text reached teachers
       * the old app had put into office groups and parents since unlinked
       * from the child — see `currentGroupRoster`.
       */
      const recipients = (
        await repo.currentGroupRoster(group.group_id)
      ).all.filter((id) => id !== user.id);
      if (recipients.length > 0) {
        /*
         * A broadcast lands in the child's own group chat, so it opens there.
         *
         * It carried no screen at all, which made it the one message in the
         * app that could not be answered: tapping it opened nothing, and a
         * parent who wanted to reply had to find the chat themselves. It is
         * the same thread an ordinary message in this group opens, addressed
         * the same way, because to the family it is the same conversation —
         * that it went out to a hundred children at once is our business, not
         * theirs.
         */
        const screen = SCREEN.conversation(
          `${input.chat_type}:${kidId}`,
          group.student.name?.trim() || "Student",
          true,
        );
        await sendPushToUsers({
          userIds: recipients,
          title: `New message from ${user.name ?? "School"}`,
          body: input.message ? input.message : "Sent an attachment",
          url: screen.url,
          route: screen.route,
          params: screen.params,
        });
      }
    } catch (err) {
      console.error("[conversations] broadcast FCM failed", err);
    }
  }
  return sent;
}

/** Open (and ensure) a kid's group for a chat type, returning the roster + conversations. */
/**
 * Everybody who belongs in this child's group, put in it.
 *
 * Only ever adds: a person who has left a room is not thrown out of a
 * conversation they have been part of, which would delete their side of it.
 *
 * This used to run only when the group was created, so a group made a year ago
 * kept the roster of that day — a teacher who joined the child's room since,
 * or a therapy group added later, was never written in. They could still read
 * and write the chat, so nothing looked wrong; they simply never heard back
 * from it, because notifications go to the members.
 */
export async function ensureGroupMembers(
  groupId: number,
  kidId: number,
  chatType: "school" | "office",
) {
  const [admins, parents, teachers] = await Promise.all([
    repo.adminUsers(),
    repo.parentsForKid(kidId),
    chatType === "school"
      ? repo.roomTeachersForKid(kidId)
      : Promise.resolve([]),
  ]);

  // Add any members not already present (type 0 = public).
  const existing = await repo.existingMemberUserIds(groupId);
  const now = new Date();
  const newMembers = [...admins, ...parents, ...teachers]
    .filter((p) => !existing.has(p.id))
    .map((p) => ({
      group_id: BigInt(groupId),
      user_id: BigInt(p.id),
      role: BigInt(p.role ?? 0),
      type: 0,
      created_at: now,
      updated_at: now,
    }));
  if (newMembers.length > 0) await repo.addGroupMembers(newMembers);

  return { admins, parents, teachers };
}

export async function openGroup(
  kidId: number,
  chatType: ChatType,
  actorId: number,
): Promise<GroupDetail | null> {
  const kid = await repo.findKid(kidId);
  if (!kid) return null;

  const groupType = chatType === "office" ? 2 : 1;
  const group =
    (await repo.findGroup(kidId, groupType)) ??
    (await repo.createGroup(kidId, groupType, randomUUID(), actorId));
  const groupId = Number(group.id);

  const { admins, parents, teachers } = await ensureGroupMembers(
    groupId,
    kidId,
    chatType,
  );

  // Resolve which parents are private + the private conversation list.
  const typeMap = await repo.parentTypes(groupId);
  const convRows = await repo.privateConversations(groupId);
  const parentIds = convRows
    .map((c) => Number(c.parent_id))
    .filter((n) => Number.isFinite(n) && n > 0);
  const names = await repo.userNames(parentIds);
  const nameById = new Map(names.map((u) => [Number(u.id), u.name]));

  return {
    group_id: groupId,
    group_uuid: group.group_uuid,
    chat_type: chatType,
    group_type: groupType,
    student: {
      id: Number(kid.id),
      name: kid.name,
      image_url: uploadUrl(kid.image),
    },
    admins: admins.map(person),
    parents: parents.map((p) => ({
      ...person(p),
      is_private: typeMap.get(p.id) === 1,
    })),
    teachers: teachers.map(person),
    conversations: convRows.map((c) => ({
      conversation_id: c.conversation_id,
      parent_id: c.parent_id != null ? Number(c.parent_id) : null,
      parent_name:
        c.parent_id != null
          ? (nameById.get(Number(c.parent_id)) ?? null)
          : null,
    })),
  };
}

/** Toggle a parent's conversation public (0) ↔ private (1) (legacy `updateConversationType`). */
export async function setConversationType(
  input: ConversationTypeInput,
): Promise<void> {
  await repo.setMemberType(input.group_id, input.parent_id, input.convo_type);
  const adminId = input.admin_id ?? null;

  if (input.convo_type === 0) {
    await repo.softDeleteConversation(input.group_id, input.parent_id, adminId);
    return;
  }
  const existing = await repo.findConversation(
    input.group_id,
    input.parent_id,
    adminId,
  );
  if (existing) {
    if (existing.deleted_at != null) {
      await repo.restoreConversation(Number(existing.id));
    }
  } else {
    await repo.createConversation(
      input.group_id,
      input.parent_id,
      adminId,
      randomUUID(),
    );
  }
}
