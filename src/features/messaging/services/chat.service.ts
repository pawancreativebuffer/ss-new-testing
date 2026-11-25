import "server-only";

/**
 * Firestore-backed chat threads (Phase 7b/7c + Phase 9). Group conversations, staff groups, private
 * parent conversations and 1:1 staff/admin chats keep their message *bodies* in Firestore
 * (CLAUDE.md §6); each chat type maps to its own collection. Sending mirrors the legacy
 * `MessageController` web flow: write Firestore, fire an FCM push to the other participants, and
 * (for 1:1 chats) persist a `messages` row so the mobile/Bearer API stays in sync. Opening a chat
 * resets the reader's unread counter. Falls back to no-ops when Firebase is not configured.
 */
import { uploadUrl } from "@/lib/format";
import {
  appendChatMessage,
  CHAT_COLLECTION,
  chatRecipients,
  findOrCreateDirectChat,
  listChatMessages,
  type ChatMessage,
} from "@/server/firebase/firestore";
import * as conversationsRepo from "@/server/repositories/conversations.repository";
import * as repo from "@/server/repositories/messages.repository";
import { saveUpload, type Uploadable } from "@/server/storage";
import {
  SCREEN,
  screenData,
} from "@/features/notifications/lib/notification-screens";
import type { AuthUser } from "@/types";

import { chatRoleName } from "../lib/chat-membership";
import { notifyChatMessage, seenChat } from "./message-notifications";

export type ChatKind = keyof typeof CHAT_COLLECTION;

function collectionFor(kind: ChatKind): string {
  return CHAT_COLLECTION[kind]();
}

function roleName(role: number | null): string {
  return chatRoleName(role);
}

export async function listMessages(
  kind: ChatKind,
  docId: string,
): Promise<ChatMessage[]> {
  return (await listChatMessages(collectionFor(kind), docId, 200)).messages;
}

/** Mark a chat read for the current user (legacy seen reset on open). */
export function markSeen(kind: ChatKind, docId: string, userId: number) {
  return seenChat(collectionFor(kind), docId, userId);
}

export async function postMessage(
  kind: ChatKind,
  docId: string,
  user: AuthUser,
  input: {
    message?: string | null;
    file?: Uploadable | null;
    receiverId?: number;
  },
): Promise<ChatMessage | null> {
  const collection = collectionFor(kind);
  let fileUrl: string | null = null;
  if (input.file) {
    const { path } = await saveUpload(input.file, "message");
    fileUrl = uploadUrl(path);
  }
  const id = await appendChatMessage(collection, docId, {
    sender_id: user.id,
    sender_name: user.name,
    sender_image_url: uploadUrl(user.image),
    message: input.message ?? null,
    file_url: fileUrl,
  });
  if (!id) return null;

  // Mirror 1:1 staff/admin chats into the MySQL `messages` table so the mobile/Bearer API (which
  // reads MySQL) sees web-sent messages — legacy `MessageController@store`.
  if ((kind === "staff" || kind === "admin") && input.receiverId) {
    try {
      const receiver = await repo.findUser(input.receiverId);
      const now = new Date();
      await repo.createMessage({
        sender_id: BigInt(user.id),
        receiver_id: BigInt(input.receiverId),
        message: input.message ? input.message : null,
        file_name: fileUrl ? (fileUrl.split("/").pop() ?? null) : null,
        sender_rolename: roleName(user.role),
        receiver_rolename: roleName(receiver?.role ?? null),
        status: 0,
        created_at: now,
        updated_at: now,
      });
    } catch (err) {
      console.error("[chat] MySQL mirror failed", err);
    }
  }

  // Push the new message to the other participants (legacy `sendMessageNotification`).
  try {
    const recipients = await recipientsFor(kind, collection, docId, user.id);
    if (recipients.length > 0) {
      await notifyChatMessage({
        receiverIds: recipients,
        title: user.name,
        body: input.message ? input.message : "Sent an attachment",
        screen: SCREEN.messages(),
        senderId: user.id,
        docId,
      });
    }
  } catch (err) {
    console.error("[chat] FCM push failed", err);
  }

  return {
    id,
    sender_id: user.id,
    sender_name: user.name,
    message: input.message ?? null,
    file_url: fileUrl,
    created_at: new Date().toISOString(),
    // A message can only be edited, deleted or reacted to after it exists.
    edited_at: null,
    deleted_at: null,
    reactions: {},
    // This path is the legacy direct-message surface, which has no reply.
    reply_to: null,
  };
}

/**
 * Open (find or create) a 1:1 staff/admin chat with another user, returning its Firestore doc id
 * (legacy `createNewChat`). Staff chats bundle every school admin alongside the teacher (so all
 * admins share one chat with that teacher); admin chats are just the two admins.
 */
export async function openDirectChat(
  audience: "staff" | "admin",
  user: AuthUser,
  otherUserId: number,
): Promise<string | null> {
  const collection =
    audience === "admin" ? CHAT_COLLECTION.admin() : CHAT_COLLECTION.staff();

  const adminIds = await repo.schoolAdminUserIds();
  let userIds: number[];
  let extra: Record<string, unknown> = {};
  if (audience === "staff") {
    // teacher + all school admins (legacy bundles admins so any admin can chat the teacher).
    userIds = [...new Set([otherUserId, ...adminIds, user.id])];
    extra = {
      admin_ids: [...adminIds].sort((a, b) => a - b),
      teacher_id: otherUserId,
    };
  } else {
    userIds = [...new Set([user.id, otherUserId])];
  }

  const users = await repo.usersForChat(userIds);
  const usersForDoc = users.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    user_image: uploadUrl(u.image),
  }));
  return findOrCreateDirectChat(collection, userIds, usersForDoc, extra);
}

/**
 * Who is told about a message, by the kind of chat it went into.
 *
 * A child's group and a family's private thread are answered from today's
 * roster. They used to be answered from the Firestore document, whose only
 * record of who is in a child's chat is `unreadMessages` — a key for everybody
 * who ever opened it. So a parent who had once opened another family's private
 * thread in the old app went on being sent every message in it, text and all,
 * and tapping the notification only told them it belonged to another family.
 * The portal's Conversations screen writes through here, which is how that
 * reached people.
 *
 * Staff conversations are not a child's, and their documents do name their
 * people, so they are left as they were.
 */
async function recipientsFor(
  kind: ChatKind,
  collection: string,
  docId: string,
  senderId: number,
): Promise<number[]> {
  if (kind === "group") {
    const group = await conversationsRepo.findGroupByUuid(docId);
    if (!group) return [];
    const { all } = await conversationsRepo.currentGroupRoster(
      Number(group.id),
    );
    return all.filter((id) => id !== senderId);
  }
  if (kind === "conversation") {
    const conv = await conversationsRepo.findConversationByUuid(docId);
    if (!conv?.group_id) return [];
    const { staff, parents } = await conversationsRepo.currentGroupRoster(
      Number(conv.group_id),
    );
    const parentId = conv.parent_id != null ? Number(conv.parent_id) : null;
    const family =
      parentId != null && parents.includes(parentId) ? [parentId] : [];
    return [...new Set([...family, ...staff])].filter((id) => id !== senderId);
  }
  return chatRecipients(collection, docId, senderId);
}
