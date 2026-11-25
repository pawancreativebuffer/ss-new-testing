"use server";

/**
 * Server actions for Firestore-backed chat threads (Phase 7b/7c). The client passes a chat `kind`
 * (mapped server-side to a Firestore collection) + the document id (`group_uuid` /
 * `conversation_id`); arbitrary collection names are never accepted from the client.
 */
import { redirect } from "next/navigation";
import { z } from "zod";

import { ROLE, SCHOOL_PORTAL_ROLES, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { getCurrentUser } from "@/server/auth/session";
import {
  CHAT_COLLECTION,
  chatParticipantIds,
  type ChatMessage,
} from "@/server/firebase/firestore";
import { fileOrKey } from "@/server/http";
import { can } from "@/server/rbac/access";
import * as conversationsRepo from "@/server/repositories/conversations.repository";
import * as staffGroupsRepo from "@/server/repositories/staff-groups.repository";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

import { mayOpenChat } from "./lib/chat-membership";
import {
  listMessages,
  markSeen,
  openDirectChat,
  postMessage,
  type ChatKind,
} from "./services/chat.service";

const KINDS = [
  "group",
  "conversation",
  "staffGroup",
  "admin",
  "staff",
] as const;
const kindSchema = z.enum(KINDS);

async function requireSchoolUser(
  /** What a written role needs on Messages — Write to send. */
  needed: AccessLevel = "read",
): Promise<AuthUser | null> {
  const user = await getCurrentUser();
  /*
   * No session is not an empty school.
   *
   * The session lasts 540 minutes, so it runs out in the middle of an ordinary
   * afternoon — and every read in this file used to answer the expired one with
   * a tidy nothing: an empty page, an empty list, a count of zero. The roster
   * emptied with the user's own name still in the header, and the office read
   * it as the data being gone. A redirect on the page would not have caught
   * this, because the action runs whether or not a cookie came with it; so the
   * action says where to go. A role that simply has no business here still
   * answers as it did — that is a refusal, not a lost session.
   */
  if (!user) redirect(ROUTES.auth.login);
  /* Staff under a written role message as a teacher does, by their level on
     Messages; which chats they reach is still asked chat by chat. */
  if (user.role === ROLE.CUSTOM)
    return (await can(user, "messages", needed)) ? user : null;
  if (!SCHOOL_PORTAL_ROLES.includes(user.role as Role)) return null;
  return user;
}

/**
 * Whether this person is in the chat they named.
 *
 * These actions are addressed by the Firestore document itself, and being a
 * member of the school was the whole of the check — so a staff login that came
 * by a document id could read a family's chat or a staff group it is not in,
 * and write into either. The bearer API asks the same question in
 * `chat-thread.service`; this is the same answer for the screens that address a
 * chat directly.
 *
 * The roster comes from the database for the chats that have one, because that
 * is what the members actually are: a Firestore document's own fields are the
 * push list, which is close but not the same thing. For a staff or admin 1:1
 * the document is the only record there is, so it answers for itself.
 */
async function mayUseChat(
  user: AuthUser,
  kind: ChatKind,
  docId: string,
): Promise<boolean> {
  if (user.role === ROLE.SCHOOL_ADMIN) return true;

  if (kind === "group") {
    const group = await conversationsRepo.findGroupByUuid(docId);
    if (!group) return false;
    return mayOpenChat(
      user,
      (await conversationsRepo.currentGroupRoster(Number(group.id))).all,
    );
  }

  if (kind === "conversation") {
    const conv = await conversationsRepo.findConversationByUuid(docId);
    if (!conv?.group_id) return false;
    const parentId = conv.parent_id != null ? Number(conv.parent_id) : null;
    const roster = await conversationsRepo.currentGroupRoster(
      Number(conv.group_id),
    );
    const family =
      parentId && roster.parents.includes(parentId) ? [parentId] : [];
    return mayOpenChat(user, [...family, ...roster.staff]);
  }

  if (kind === "staffGroup") {
    const group = await staffGroupsRepo.findGroupByConversationId(docId);
    if (!group) return false;
    const [members, admins] = await Promise.all([
      staffGroupsRepo.memberUserIds(Number(group.id)),
      staffGroupsRepo.adminUserIds(),
    ]);
    return mayOpenChat(user, [...members, ...admins]);
  }

  const collection =
    kind === "admin" ? CHAT_COLLECTION.admin() : CHAT_COLLECTION.staff();
  return mayOpenChat(user, await chatParticipantIds(collection, docId));
}

export async function listChatAction(
  kind: ChatKind,
  docId: string,
): Promise<ChatMessage[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  if (!kindSchema.safeParse(kind).success || !docId) return [];
  // An empty thread, not somebody else's: the screen shows "no messages yet".
  if (!(await mayUseChat(user, kind, docId))) return [];
  return listMessages(kind, docId);
}

export async function sendChatAction(
  formData: FormData,
): Promise<
  { ok: true; data: ChatMessage | null } | { ok: false; error: string }
> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: "Your session has expired. Please sign in again.",
    };

  const kind = formData.get("kind");
  const docId = String(formData.get("docId") ?? "");
  const message = String(formData.get("message") ?? "").trim();
  /*
   * The attachment, whether it came as bytes or as a key.
   *
   * The composer uploads straight to S3 and sends back the key it was given —
   * a photograph has no business travelling through this server twice. Only
   * `file` was read here, so every attachment sent from these screens was
   * dropped on the floor: a message with a picture and no words came back
   * "Type a message or attach a file", and one with a caption went out as the
   * caption alone. `fileOrKey` takes both, and checks a key against the bucket
   * before anything is stored against it.
   */
  const file = await fileOrKey(formData, "file");

  const parsedKind = kindSchema.safeParse(kind);
  if (!parsedKind.success || !docId) {
    return {
      ok: false,
      error:
        "We could not tell which chat that was. Please open it again from your messages.",
    };
  }
  if (!message && !file) {
    return { ok: false, error: "Type a message or attach a file." };
  }
  if (!(await mayUseChat(user, parsedKind.data, docId))) {
    return { ok: false, error: "You are not in this conversation." };
  }
  const receiverRaw = Number(formData.get("receiverId"));
  const receiverId =
    Number.isFinite(receiverRaw) && receiverRaw > 0 ? receiverRaw : undefined;
  const data = await postMessage(parsedKind.data, docId, user, {
    message: message || null,
    file,
    receiverId,
  });
  return { ok: true, data };
}

/** Reset the current user's unread counter for a chat (legacy seen-on-open). */
export async function markChatSeenAction(
  kind: ChatKind,
  docId: string,
): Promise<void> {
  const user = await requireSchoolUser();
  if (!user) return;
  if (!kindSchema.safeParse(kind).success || !docId) return;
  /* Marking a chat seen writes a counter into its document under this user's
     id, so a chat that is not theirs is not theirs to touch either. */
  if (!(await mayUseChat(user, kind, docId))) return;
  await markSeen(kind, docId, user.id);
}

/** Open (find-or-create) a 1:1 staff/admin chat with a user; returns its Firestore doc id. */
export async function openDirectChatAction(
  audience: "staff" | "admin",
  otherUserId: number,
): Promise<string | null> {
  const user = await requireSchoolUser("write");
  if (!user) return null;
  if (!Number.isFinite(otherUserId) || otherUserId <= 0) return null;
  return openDirectChat(audience, user, otherUserId);
}
