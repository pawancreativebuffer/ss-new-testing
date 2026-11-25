import "server-only";

/**
 * One chat thread — of any kind.
 *
 * The app's list gives every chat an id (`school:128`, `staff:61`, `group:11`…).
 * That same id arrives here and the server decides which Firestore collection
 * and document to open. Separate endpoints per kind would have pushed "which
 * endpoint for which chat" into the app — and one day it opens the wrong chat.
 */
import { randomUUID } from "node:crypto";

import { ROLE } from "@/config/constants";
import { uploadUrl } from "@/lib/format";
import {
  appendChatMessage,
  CHAT_COLLECTION,
  chatParticipantIds,
  deleteChatMessage,
  EDIT_WINDOW_MS,
  editChatMessage,
  fileTypeOf,
  findOrCreateDirectChat,
  getChatMessage,
  getChatMeta,
  listChatMessages,
  listParticipantChats,
  toggleReaction,
  type ChatMessage,
  type MessageMutationError,
  type ReplyQuote,
} from "@/server/firebase/firestore";
import { ApiError } from "@/server/http";
import { can, kidScopeFor } from "@/server/rbac/access";
import * as conversationsRepo from "@/server/repositories/conversations.repository";
import * as messagesRepo from "@/server/repositories/messages.repository";
import * as staffGroupsRepo from "@/server/repositories/staff-groups.repository";
import { saveUpload, type Uploadable } from "@/server/storage";
import {
  ensureGroupMembers,
  openGroup,
} from "@/features/conversations/services/conversations.service";
import { SCREEN } from "@/features/notifications/lib/notification-screens";
import type { AuthUser } from "@/types";

import { isStaffMember, mayOpenChat } from "../lib/chat-membership";
import { openDirectChat } from "./chat.service";
import { notifyChatMessage, seenChat } from "./message-notifications";

/** The list row-id format — `kind:id`. */
export interface ChatRef {
  kind:
    | "school"
    | "office"
    | "private"
    | "admin"
    | "group"
    | "staff"
    /** `parent:<groupId>:<parentUserId>` — one parent's private thread. */
    | "parent";
  id: string;
}

export interface ThreadMessage {
  id: string;
  sender_id: number | null;
  sender_name: string | null;
  sender_image_url: string | null;
  message: string | null;
  file_url: string | null;
  created_at: string | null;
  is_mine: boolean;
  /** Set once edited — clients show an "edited" marker. */
  edited_at: string | null;
  /** Set on a soft delete; `message` is a placeholder by then. */
  deleted_at: string | null;
  /** emoji → user ids. */
  reactions: Record<string, number[]>;
  /** Whether this viewer may still edit it — the client shouldn't recompute the window. */
  can_edit: boolean;
  /**
   * The message this one answers, as it read when the reply was sent.
   *
   * A stored snapshot, not a live lookup: the original may since have been
   * edited or deleted, and the quote should keep showing what was actually
   * being answered. It also means a thread of replies costs no extra reads.
   */
  reply_to: ReplyQuote | null;
  /**
   * The state of a message you sent — `sent`, `delivered`, or `seen`.
   *
   * `null` on other people's messages, where it would mean nothing.
   */
  status: "sent" | "delivered" | "seen" | null;
}

/**
 * Who has read a message.
 *
 * The Firestore doc holds one counter per user — how many messages they have
 * read. So user `u` has read the message at position `index` if their counter
 * is not below `index`. There is no per-message flag written anywhere; this is
 * the legacy scheme and both apps build their ticks from it.
 */
function statusOf(
  index: number,
  readCounts: Record<string, number>,
  others: number[],
): "sent" | "delivered" | "seen" {
  if (others.length === 0) return "sent";
  const seenBy = others.filter((id) => (readCounts[String(id)] ?? 0) >= index);
  if (seenBy.length === others.length) return "seen";
  return seenBy.length > 0 ? "delivered" : "sent";
}

/** Firestore's ChatMessage → the API's ThreadMessage. */
function toThreadMessage(
  m: ChatMessage,
  auth: AuthUser,
  status: ThreadMessage["status"] = null,
): ThreadMessage {
  const mine = m.sender_id === auth.id;
  const sentAt = m.created_at ? Date.parse(m.created_at) : NaN;
  return {
    status: mine ? status : null,
    id: m.id,
    sender_id: m.sender_id,
    sender_name: m.sender_name,
    sender_image_url: null,
    message: m.message,
    file_url: m.file_url,
    created_at: m.created_at,
    is_mine: mine,
    edited_at: m.edited_at,
    deleted_at: m.deleted_at,
    reactions: m.reactions,
    reply_to: m.reply_to,
    can_edit:
      mine &&
      !m.deleted_at &&
      (!Number.isFinite(sentAt) || Date.now() - sentAt <= EDIT_WINDOW_MS),
  };
}

/**
 * Turns a Firestore-layer failure into an HTTP response.
 *
 * "Not your message" and "no such message" have to stay distinct — otherwise
 * the client cannot tell whether retrying is worth anything.
 */
function mutationError(code: MessageMutationError): ApiError {
  switch (code) {
    case "not_found":
      return new ApiError(
        "We could not find that message. It may have been removed.",
        404,
      );
    case "not_yours":
      return new ApiError(
        "A message can only be changed by the person who sent it.",
        403,
      );
    case "too_old":
      return new ApiError("This message is too old to edit.", 422);
    case "deleted":
      return new ApiError("This message was deleted.", 410);
    default:
      return new ApiError(
        "Messaging is not available right now. Please try again shortly.",
        503,
      );
  }
}

/** One tab in the strip inside a chat. */
export interface ThreadTab {
  /** This tab's chat ref — switching tabs means another chat in the same screen. */
  key: string;
  label: string;
  /**
   * How many messages in this tab are still unread.
   *
   * Without it the strip hides where the work is — an admin would have to open
   * every parent's tab to see whether anything new arrived.
   */
  unread: number;
  /**
   * This tab's Firestore document id — `null` until its first message.
   *
   * Without it an open chat cannot tell whether an incoming socket event
   * belongs to one of its sibling tabs, so a message arriving in another tab
   * lit no dot until the screen was left and reopened. It costs nothing to
   * send: `tabsFor` already resolves these ids to read the unread counts.
   */
  doc_id: string | null;
}

export interface ThreadResult {
  /**
   * This chat's Firestore document id.
   *
   * Socket events are matched on it, not on `ref`, because `ref` differs per
   * recipient — the same admin chat is `admin:324` to me and `admin:2` to
   * Caitlyn. The document id is the same for both.
   */
  doc_id: string | null;
  /**
   * The Firestore collection name.
   *
   * The client needs it when it sends typing. Keeping the map on the client
   * would put those names in two places (here, and hardcoded there) and one day
   * they would drift — and then typing would stop silently, with no error.
   */
  collection: string;
  title: string;
  subtitle: string | null;
  is_group: boolean;
  /** Whether messages older than this page exist. */
  has_more: boolean;
  /**
   * Every chat for one child — "All" (the family group) and each private parent.
   *
   * These are tabs inside a single chat rather than separate list rows, because
   * they are all one child's conversation. Four parents as separate rows would
   * put one student in the chat list five times — and the choice is either/or
   * anyway: making a parent private is exactly what closes the family group for
   * them.
   */
  tabs: ThreadTab[];
  messages: ThreadMessage[];
}

/** Messages per page — the chat screen never shows more than this at once. */
const PAGE_SIZE = 50;
/**
 * What somebody is told when the chat they asked for is not theirs.
 *
 * It does not say whether the conversation exists. Someone typing addresses to
 * see what comes back learns nothing from it either way.
 */
const NOT_IN_CHAT = "You are not in this conversation.";

const MAX_PAGE_SIZE = 100;

const KINDS = new Set([
  "school",
  "office",
  "private",
  "admin",
  "group",
  "staff",
  "parent",
]);

/** `"school:128"` → `{ kind, id }`. A malformed ref is a 422. */
/**
 * The chat's address as the person being notified would write it.
 *
 * A group thread has one address everybody shares. A one-to-one thread does
 * not: each side addresses it by the *other* person's id, so a notification
 * that carried the sender's own address would open the sender's own chat with
 * themselves. Here the sender is the "other" person, so their id is used.
 */
export function chatIdForRecipient(
  ref: ChatRef,
  resolved: Resolved,
  auth: AuthUser,
): string {
  switch (ref.kind) {
    case "school":
    case "office":
    case "group":
    case "private":
      return `${ref.kind}:${ref.id}`;
    // A parent's private thread is addressed by its conversation uuid.
    case "parent":
      return resolved.docId ? `private:${resolved.docId}` : "";
    default:
      /*
       * staff / admin — named after who is writing, from the reader's side,
       * and in the same collection the message went into.
       *
       * The kind used to come from the writer's role, so the office writing to
       * a teacher in their staff chat addressed it as `admin:2` — the teacher's
       * other, empty chat with the office — and tapping the notification opened
       * "No messages yet". Each kind is its own collection (see `resolve`), and
       * both sides call a chat by the same kind.
       */
      return `${ref.kind}:${auth.id}`;
  }
}

export function parseChatRef(raw: string): ChatRef {
  const [kind = "", ...rest] = raw.split(":");
  const id = rest.join(":");
  if (!KINDS.has(kind) || !id) {
    throw new ApiError(
      "We could not tell which chat that was. Please open it again from your messages.",
      422,
    );
  }
  return { kind: kind as ChatRef["kind"], id };
}

interface Resolved {
  collection: string;
  docId: string | null;
  title: string;
  subtitle: string | null;
  isGroup: boolean;
  /** Who to push to — the other user in a 1:1. */
  recipientIds: number[];
  /**
   * A staff chat's whole channel — every school admin and the teacher — so a
   * message reaches all of them, as the old app sends it. Null for any other
   * kind.
   */
  officeLine?: { teacherId: number; memberIds: number[] } | null;
}

/**
 * Resolves a chat ref to a Firestore collection + document.
 *
 * `create` is true only when sending a message. Creating on read would be
 * wrong — every chat opened would leave another empty document behind.
 */
/**
 * Brings a child's group roster up to date before a private thread is resolved.
 *
 * The school and office threads do this already: the roster is written once,
 * when the group is created, so a teacher who joined the child's room
 * afterwards is in no group at all until somebody opens one of those. The
 * parent's own private thread read the same stale roster and never topped it
 * up — so that teacher was not a recipient of it, got no push when a family
 * wrote, and the thread only came right if somebody happened to open the
 * classroom chat for the same child.
 *
 * Takes the group's own `group_type` as the kind, so a private thread hanging
 * off an office group tops up the office roster and not the classroom's.
 */
async function freshenGroup(groupId: number): Promise<void> {
  try {
    const group = await conversationsRepo.findGroupById(groupId);
    const kidId = group?.kid_id != null ? Number(group.kid_id) : 0;
    if (!kidId) return;
    await ensureGroupMembers(
      groupId,
      kidId,
      group?.group_type === 2 ? "office" : "school",
    );
  } catch (err) {
    /* A roster that could not be topped up is yesterday's roster, which is
       what this has always fallen back to. Not worth failing a message over. */
    console.error("[chat] could not refresh the group roster", err);
  }
}

/**
 * Whether staff under a written role may open a child's chat.
 *
 * They are on no chat's roster — the roster is the room's teachers, the
 * office and the family — so their reach is their role's instead: the
 * children it reaches on Messages, and Office chats only with Admin there,
 * since office chats hold no teachers either.
 */
export async function writtenRoleMayOpen(
  auth: AuthUser,
  kidId: number | null,
  office: boolean,
): Promise<boolean> {
  if (!kidId) return false;
  if (office && !(await can(auth, "messages", "admin"))) return false;
  const reach = await kidScopeFor(auth, "messages");
  return reach === undefined || reach.includes(kidId);
}

/** The child and kind of a child's chat group, for a written role's check. */
export async function groupKid(
  groupId: number | null,
): Promise<{ kidId: number | null; office: boolean }> {
  const group = groupId ? await conversationsRepo.findGroupById(groupId) : null;
  return {
    kidId: group?.kid_id != null ? Number(group.kid_id) : null,
    office: group?.group_type === 2,
  };
}

async function resolve(
  ref: ChatRef,
  auth: AuthUser,
  create = false,
): Promise<Resolved> {
  if (ref.kind === "school" || ref.kind === "office") {
    const kidId = Number(ref.id);
    const groupType = ref.kind === "office" ? 2 : 1;
    /* Asked before anything is opened: a chat out of reach is not created
       on the way to being refused. */
    if (
      auth.role === ROLE.CUSTOM &&
      !(await writtenRoleMayOpen(auth, kidId, ref.kind === "office"))
    ) {
      throw new ApiError(NOT_IN_CHAT, 403);
    }
    let group = await conversationsRepo.findGroup(kidId, groupType);

    /**
     * A child with no group yet gets one on first open.
     *
     * These groups are created lazily, and until now only the school's own
     * Conversations screen did it. A student nobody had opened from that screen
     * therefore had no group at all — so their own parent saw nothing in the
     * list and got "This conversation is not available yet" when they tried to
     * write. A parent being unable to reach their child's school is not a state
     * worth preserving.
     *
     * `openGroup` is the same call the school side makes: it creates the group
     * and fills the roster (admins, parents, and the room's teachers for a
     * school group). It runs only when the group is missing, so an existing
     * chat still opens with reads alone.
     */
    if (!group) {
      await openGroup(
        kidId,
        ref.kind === "office" ? "office" : "school",
        auth.id,
      );
      group = await conversationsRepo.findGroup(kidId, groupType);
    } else {
      /*
       * And an existing group is brought up to date.
       *
       * The roster was written once, when the group was created, and never
       * again — so a teacher who joined the child's room afterwards, or the
       * therapy group they were added to later, was not in it. They could read
       * and write the chat all the same, which is why nobody noticed: what they
       * did not get was anything coming back. Only missing people are added;
       * nobody is ever removed.
       */
      await ensureGroupMembers(
        Number(group.id),
        kidId,
        ref.kind === "office" ? "office" : "school",
      );
    }

    const kidName = await conversationsRepo.findKidName(kidId);
    /*
     * Everybody in the group, so a message about a child actually reaches them.
     *
     * This was empty, which meant the one chat a family uses most sent no
     * notification at all: the message was there when somebody next opened the
     * app, and until then nobody knew. The other chats have always pushed —
     * this one was the exception nobody noticed, because on screen it looks the
     * same as any other.
     *
     * The writer is dropped from the list further down, as everywhere else.
     */
    /* Today's roster, not everybody `group_member` has ever listed — see
       `currentGroupRoster`. This list is who the push goes to, and the push
       carries the message. */
    const memberIds = group
      ? (await conversationsRepo.currentGroupRoster(Number(group.id))).all
      : [];

    /*
     * And only the people in it may read it.
     *
     * The roster is the answer to who those are — the same list the chat list
     * is built from, so this refuses exactly what the list does not offer. It
     * is asked only once the group exists: without one there is no document and
     * so nothing to read, and the caller is told that instead.
     */
    if (group && auth.role !== ROLE.CUSTOM && !mayOpenChat(auth, memberIds)) {
      throw new ApiError(NOT_IN_CHAT, 403);
    }

    return {
      collection: CHAT_COLLECTION.group(),
      docId: group?.group_uuid ?? null,
      title: kidName ?? "Student",
      subtitle:
        ref.kind === "office" ? "Office messaging" : "Classroom messaging",
      isGroup: true,
      recipientIds: memberIds.filter((id) => id !== auth.id),
    };
  }

  /**
   * `parent:<groupId>:<parentUserId>` — a child's parent's private thread.
   *
   * The ref carries the group and the parent, not the conversation's uuid. The
   * tab is shown whether or not that conversation has started, and until then
   * there is no uuid. This way the tab's address does not change when the first
   * message is sent.
   *
   * The conversation is created only when the first message goes out — merely
   * opening a chat should not write a database row. And creating it leaves
   * `group_member.type` alone: that is a separate setting which closes the
   * family group (for split families), and sending one private message does not
   * mean that.
   */
  if (ref.kind === "parent") {
    const [rawGroup, rawParent] = ref.id.split(":");
    const groupId = Number(rawGroup);
    const parentId = Number(rawParent);
    if (!Number.isFinite(groupId) || !Number.isFinite(parentId)) {
      throw new ApiError(
        "We could not tell which chat that was. Please open it again from your messages.",
        422,
      );
    }

    /**
     * A parent may open only their own private thread.
     *
     * Hiding the tab in the UI is not enough — the chat's address is
     * `parent:<group>:<user>`, which anyone can type by hand. Keeping separated
     * parents away from each other's messages is the whole point of this
     * feature, so the check belongs here.
     */
    if (auth.role === ROLE.PARENT && parentId !== auth.id) {
      throw new ApiError("This conversation belongs to another family.", 403);
    }
    if (auth.role === ROLE.CUSTOM) {
      const { kidId, office } = await groupKid(groupId);
      if (!(await writtenRoleMayOpen(auth, kidId, office))) {
        throw new ApiError(NOT_IN_CHAT, 403);
      }
    }

    const parent = await messagesRepo.findUser(parentId);
    let docId =
      (await conversationsRepo.findParentConversation(groupId, parentId))
        ?.conversation_id ?? null;

    if (!docId && create) {
      const uuid = randomUUID();
      await conversationsRepo.createConversation(groupId, parentId, null, uuid);
      docId = uuid;
    }

    // Push to that parent and to the whole school side — this chat is not 1:1.
    await freshenGroup(groupId);
    const roster = await conversationsRepo.currentGroupRoster(groupId);
    const staff = roster.staff;
    /* The thread's own parent counts only while they are still this child's
       parent. Unlinked from the child, they stop being sent its messages —
       their own private line included. */
    const family = roster.parents.includes(parentId) ? [parentId] : [];
    /* The same people are the ones allowed in: that parent, and the school
       side of their child's group. The check above covers a parent reaching for
       another family's thread; this one covers everybody else. */
    if (
      auth.role !== ROLE.CUSTOM &&
      !mayOpenChat(auth, [...family, ...staff])
    ) {
      throw new ApiError(NOT_IN_CHAT, 403);
    }
    return {
      collection: CHAT_COLLECTION.conversation(),
      docId,
      title: parent?.name?.trim() || "Parent",
      subtitle: "Private conversation",
      isGroup: true,
      recipientIds: [...new Set([...family, ...staff])].filter(
        (id) => id !== auth.id,
      ),
    };
  }

  if (ref.kind === "private") {
    // The title is the parent's name — "Private chat" would not say who the
    // conversation is with.
    const conv = await conversationsRepo.findConversationByUuid(ref.id);
    const parentId = conv?.parent_id != null ? Number(conv.parent_id) : null;
    // The same check on `private:<uuid>` — another address for the same thread.
    if (auth.role === ROLE.PARENT && parentId !== auth.id) {
      throw new ApiError("This conversation belongs to another family.", 403);
    }
    if (auth.role === ROLE.CUSTOM) {
      const { kidId, office } = await groupKid(
        conv?.group_id != null ? Number(conv.group_id) : null,
      );
      if (!(await writtenRoleMayOpen(auth, kidId, office))) {
        throw new ApiError(NOT_IN_CHAT, 403);
      }
    }
    const parent = parentId ? await messagesRepo.findUser(parentId) : null;
    if (conv?.group_id) await freshenGroup(Number(conv.group_id));
    const roster = conv?.group_id
      ? await conversationsRepo.currentGroupRoster(Number(conv.group_id))
      : { all: [], staff: [], parents: [] };
    const staff = roster.staff;
    // As above: the thread's parent, while they are still this child's parent.
    const family =
      parentId && roster.parents.includes(parentId) ? [parentId] : [];
    /* A uuid with no conversation row behind it leaves nobody to check against,
       and the document may still be there to read — so that answers no. */
    if (
      auth.role !== ROLE.CUSTOM &&
      !mayOpenChat(auth, [...family, ...staff])
    ) {
      throw new ApiError(NOT_IN_CHAT, 403);
    }
    return {
      collection: CHAT_COLLECTION.conversation(),
      docId: ref.id,
      title: parent?.name?.trim() || "Private chat",
      subtitle: "Private conversation",
      // It is a group — that parent plus the whole school side.
      isGroup: true,
      recipientIds: [...new Set([...family, ...staff])].filter(
        (id) => id !== auth.id,
      ),
    };
  }

  if (ref.kind === "group") {
    const groupId = Number(ref.id);
    const group = await staffGroupsRepo.findGroup(groupId);
    if (!group)
      throw new ApiError(
        "We could not find that group. It may have been removed.",
        404,
      );

    /*
     * The group's own members, plus the office as it stands today.
     *
     * This was empty too, for the same reason the family group was: nobody
     * noticed, because a staff group looks no different on screen from a chat
     * that does notify. A shift swap or a closure posted to a group reached
     * whoever happened to open the app next, and nobody else.
     *
     * The admin members were written into the group the day it was created and
     * never again, so an admin hired since is in no group at all — while every
     * staff group is meant to include the whole office, which is exactly why
     * creating one adds every admin there is. Reading the current admins is the
     * same top-up the school group does with its roster; without it the people
     * who answer these messages are the ones who never hear them.
     *
     * The writer is dropped below, as everywhere else.
     */
    const [memberIds, adminIds] = await Promise.all([
      staffGroupsRepo.memberUserIds(groupId),
      staffGroupsRepo.adminUserIds(),
    ]);

    /*
     * Members only — the office included, as above.
     *
     * The chat list already drops the groups somebody is not in, for exactly
     * this reason; the address was still open to anyone who typed it.
     */
    if (!mayOpenChat(auth, [...memberIds, ...adminIds])) {
      throw new ApiError(NOT_IN_CHAT, 403);
    }

    return {
      collection: CHAT_COLLECTION.staffGroup(),
      docId: group.conversation_id,
      title: group.name,
      subtitle: "Staff group",
      isGroup: true,
      recipientIds: [...new Set([...memberIds, ...adminIds])].filter(
        (id) => id !== auth.id,
      ),
    };
  }

  // staff / admin — 1:1
  const otherId = Number(ref.id);
  const other = await messagesRepo.findUser(otherId);
  if (!other)
    throw new ApiError(
      "We could not find that account. It may have been removed.",
      404,
    );

  const collection =
    ref.kind === "admin" ? CHAT_COLLECTION.admin() : CHAT_COLLECTION.staff();

  /**
   * Look for an existing chat first — not by an exact participant-set match.
   *
   * Legacy staff chat documents bundle the teacher with ALL school admins, so an
   * exact `[me, teacher]` match never hit and a fresh empty document was created
   * every time. So look instead for a document that contains both.
   */
  const mine = await listParticipantChats(collection, auth.id);
  /* A teacher has one staff chat — with the office — whichever admin it names,
     so any `staff:` ref of theirs is that chat (as their list shows it). */
  const candidates =
    ref.kind === "staff" && isStaffMember(auth.role)
      ? mine
      : mine.filter((c) => c.other_id === otherId);
  // If more than one matches, the one with the most messages is the real one.
  // Legacy data sometimes holds two documents for the same pair (an old full one
  // and an empty one) — picking the empty one makes the whole history vanish.
  let docId =
    candidates.sort((a, b) => b.message_count - a.message_count)[0]?.doc_id ??
    null;

  /*
   * A staff chat is the teacher's one line to the whole office.
   *
   * It was created with just the two people in it, so a first message from
   * here started a private thread the other admins never saw, where the old app
   * opens it with every school admin and the teacher. `openDirectChat` builds
   * that same document — and finds it if it already exists.
   */
  const teacherId =
    ref.kind === "staff"
      ? isStaffMember(auth.role)
        ? auth.id
        : isStaffMember(Number(other.role))
          ? otherId
          : null
      : null;
  if (!docId && create && teacherId != null) {
    docId = await openDirectChat("staff", auth, teacherId);
  } else if (!docId && create) {
    docId = await findOrCreateDirectChat(
      collection,
      [auth.id, otherId],
      [
        {
          id: auth.id,
          name: auth.name ?? null,
          role: auth.role ?? null,
          image_url: "",
        },
        {
          id: otherId,
          name: other.name,
          role: other.role,
          image_url: uploadUrl(other.image) ?? "",
        },
      ],
    );
  }
  // Only when sending: who to tell costs a read that opening a chat does not need.
  const officeLine =
    create && teacherId != null && docId
      ? { teacherId, memberIds: await chatParticipantIds(collection, docId) }
      : null;
  return {
    collection,
    docId,
    title: other.name ?? "Unknown",
    subtitle: null,
    isGroup: false,
    recipientIds: [otherId],
    officeLine,
  };
}

/**
 * The tabs for a child's chat — "All" plus every parent with a private chat.
 *
 * Only for school/office chats; other kinds have nothing inside them, so an
 * empty list comes back and the app does not render the strip at all.
 */
async function tabsFor(ref: ChatRef, auth: AuthUser): Promise<ThreadTab[]> {
  const authId = auth.id;
  let groupId: number;
  let allKey: string;
  /** The family group's Firestore document — the "All" tab's unread comes from it. */
  let groupUuid: string | null;

  if (ref.kind === "school" || ref.kind === "office") {
    const found = await conversationsRepo.findGroup(
      Number(ref.id),
      ref.kind === "office" ? 2 : 1,
    );
    if (!found) return [];
    groupId = Number(found.id);
    groupUuid = found.group_uuid;
    allKey = `${ref.kind}:${ref.id}`;
  } else if (ref.kind === "parent" || ref.kind === "private") {
    // The strip must stay the same while on a parent's tab, otherwise opening
    // that tab would make the other tabs disappear and leave no way back to
    // "All".
    if (ref.kind === "parent") {
      groupId = Number(ref.id.split(":")[0]);
    } else {
      const conv = await conversationsRepo.findConversationByUuid(ref.id);
      if (!conv) return [];
      groupId = Number(conv.group_id);
    }
    const group = await conversationsRepo.findGroupById(groupId);
    if (!group?.kid_id) return [];
    groupUuid = group.group_uuid;
    allKey = `${group.group_type === 2 ? "office" : "school"}:${Number(group.kid_id)}`;
  } else {
    return [];
  }

  /* Today's parents. `group_member` files a child's own login and a
     fundraising account under the parent role too, and keeps a parent who was
     unlinked from the child — each of them was given a tab of their own. */
  const parentIds = (await conversationsRepo.currentGroupRoster(groupId))
    .parents;

  /**
   * The strip when the child has more than one parent — or when a parent's
   * own thread already exists.
   *
   * With a single parent and nothing written privately, "All" and their own
   * chat are two names for the same conversation, and two tabs would ask for a
   * meaningless choice. But once a private thread exists it is a separate
   * conversation with messages in it, and the strip is the only way into it.
   * The rule used to be "two parents or nothing", so a child who had two and
   * then one — a parent unlinked, or a family that had separated — lost the
   * strip while the thread lived on: its messages were out of everybody's
   * reach, and its unread count went on lighting the child's row in the list,
   * where opening the row could never clear it. Every new message elsewhere
   * refetched the list and brought the "1" back.
   */
  const withThread = new Set(
    (await conversationsRepo.privateConversations(groupId))
      .filter((row) => row.parent_id != null && row.conversation_id)
      .map((row) => Number(row.parent_id)),
  );
  const strip = (ids: number[]) =>
    ids.length > 1 || ids.some((id) => withThread.has(id));
  if (!strip(parentIds)) return [];

  const names = await conversationsRepo.userNames(parentIds);
  const nameById = new Map(
    names
      .filter((u) => u.name?.trim())
      .map((u) => [Number(u.id), u.name as string]),
  );

  /**
   * Only parents whose user record still exists.
   *
   * Old groups hold member rows whose users have since been deleted. Those
   * showed up as a tab named "Parent" — a tab with nobody behind it that opens
   * empty.
   */
  const allKnown = parentIds.filter((id) => nameById.has(id));
  if (!strip(allKnown)) return [];

  /**
   * A parent sees only their own tab — "All" and their own name.
   *
   * Showing the other parents' tabs does two kinds of harm: the names alone
   * reveal that the school talks to them separately, and the tab would open —
   * while the whole point of this feature is that separated parents cannot see
   * each other's messages.
   */
  const known =
    auth.role === ROLE.PARENT
      ? allKnown.filter((id) => id === authId)
      : allKnown;
  if (known.length === 0) return [];

  /**
   * Every parent gets a tab, whether or not their private chat exists yet.
   *
   * The tab's address is `parent:<group>:<user>`, not the conversation uuid —
   * the uuid appears on the first message, and letting the address change would
   * pull the chat out from under the tab. "All" is always there, so the family
   * group's full history never goes out of reach.
   */
  /**
   * Each tab's unread count — from Firestore's doc-level counters.
   *
   * `unreadMessages.{userId}` says how many that user has read, so what is left
   * is `message_count - read`. These counts live on the documents, so one doc
   * read gets them — no counting of messages needed.
   */
  const conversationCollection = CHAT_COLLECTION.conversation();
  const groupCollection = CHAT_COLLECTION.group();

  const unreadOf = async (
    collection: string,
    docId: string | null,
  ): Promise<number> => {
    if (!docId) return 0;
    const meta = await getChatMeta(collection, docId);
    if (!meta) return 0;
    const read = meta.unread_messages[String(authId)] ?? 0;
    return Math.max(meta.message_count - read, 0);
  };

  const rows = await conversationsRepo.privateConversations(groupId);
  const convByParent = new Map(
    rows
      .filter((r) => r.parent_id != null && r.conversation_id)
      .map((r) => [Number(r.parent_id), r.conversation_id as string]),
  );

  const [allUnread, parentUnread] = await Promise.all([
    unreadOf(groupCollection, groupUuid),
    Promise.all(
      known.map((id) =>
        unreadOf(conversationCollection, convByParent.get(id) ?? null),
      ),
    ),
  ]);

  /**
   * A parent's own tab is called "Private", not their name.
   *
   * A parent only ever sees two tabs — the family group and their own thread —
   * so their name there answers a question nobody asked: they know who they are.
   * What they actually want to know is which of the two is the one the school
   * can see. "Private" says that; "Navneet" does not.
   *
   * Staff keep the names, because for them the name *is* the distinction —
   * which parent this thread belongs to. And either way, who is in a chat is on
   * the details screen.
   */
  const isParent = auth.role === ROLE.PARENT;

  return [
    { key: allKey, label: "All", unread: allUnread, doc_id: groupUuid },
    ...known.map((id, i) => ({
      key: `parent:${groupId}:${id}`,
      label: isParent ? "Private" : (nameById.get(id) as string),
      unread: parentUnread[i] ?? 0,
      doc_id: convByParent.get(id) ?? null,
    })),
  ];
}

export async function getThread(
  raw: string,
  auth: AuthUser,
  /** Messages older than this — the oldest loaded message's `created_at`. */
  before?: string | null,
  pageSize = PAGE_SIZE,
): Promise<ThreadResult> {
  const limit = Math.min(Math.max(1, pageSize), MAX_PAGE_SIZE);
  const resolved = await resolve(parseChatRef(raw), auth);
  const page = resolved.docId
    ? await listChatMessages(resolved.collection, resolved.docId, limit, before)
    : { messages: [], has_more: false, first_index: 0 };

  /**
   * Ticks need two things: how many messages each person has read, and who is in
   * this chat.
   *
   * Both are single doc reads — nothing is asked per message. This read comes
   * BEFORE `markChatSeen`, otherwise our own counter would move and make our own
   * messages look "seen".
   */
  const [meta, participants] = resolved.docId
    ? await Promise.all([
        getChatMeta(resolved.collection, resolved.docId),
        chatParticipantIds(resolved.collection, resolved.docId),
      ])
    : [null, [] as number[]];
  const others = participants.filter((id) => id !== auth.id);
  const readCounts = meta?.unread_messages ?? {};

  // Opening means reading — but only on the first page. Scrolling older messages
  // into view is not a new act of reading.
  if (resolved.docId && !before) {
    await seenChat(resolved.collection, resolved.docId, auth.id);
  }

  return {
    doc_id: resolved.docId,
    collection: resolved.collection,
    title: resolved.title,
    subtitle: resolved.subtitle,
    is_group: resolved.isGroup,
    tabs: await tabsFor(parseChatRef(raw), auth),
    has_more: page.has_more,
    messages: page.messages.map((m, i) =>
      toThreadMessage(
        m,
        auth,
        statusOf(page.first_index + i, readCounts, others),
      ),
    ),
  };
}

export async function postMessage(
  raw: string,
  auth: AuthUser,
  text: string | null,
  file?: Uploadable | null,
  replyToId?: string | null,
): Promise<ThreadMessage> {
  const ref = parseChatRef(raw);
  const resolved = await resolve(ref, auth, true);
  if (!resolved.docId) {
    throw new ApiError("This conversation is not available yet.", 404);
  }

  const stored = file ? (await saveUpload(file, "message")).path : null;
  const fileUrl = stored ? uploadUrl(stored) : null;

  /**
   * The quote is built here from the real message, not taken from the client.
   *
   * Only the id travels over the wire. Letting the caller send the quoted text
   * would let anyone put words in someone else's mouth, and the quote is the
   * part every reader takes as "they said this". Looking it up in this chat
   * also means a reply cannot quote a message from a conversation the sender
   * cannot see.
   *
   * A missing original is not an error — the reply simply goes without a quote,
   * which is better than refusing to send it.
   */
  let quote: ReplyQuote | null = null;
  if (replyToId) {
    const original = await getChatMessage(
      resolved.collection,
      resolved.docId,
      replyToId,
    );
    if (original && !original.deleted_at) {
      quote = {
        message_id: original.id,
        sender_id: original.sender_id,
        sender_name: original.sender_name,
        sender_image_url: null,
        text: original.message,
        file_url: original.file_url,
        file_type: fileTypeOf(original.file_url),
      };
    }
  }

  const id = await appendChatMessage(resolved.collection, resolved.docId, {
    sender_id: auth.id,
    sender_name: auth.name ?? null,
    sender_image_url: null,
    message: text,
    file_url: fileUrl,
    reply_to: quote,
  });

  /*
   * A staff chat is told to the whole channel, as the old app tells it — not
   * only to the person whose row it was opened from, which left the other
   * admins without a word of a teacher's message.
   *
   * Each side is sent to the chat as it knows it: the admins by the teacher
   * (`staff:<teacher>`), the teacher by whoever wrote. Addressing an admin by
   * the admin who wrote would open a new admin-to-admin chat instead.
   */
  const line = resolved.officeLine;
  if (line && resolved.docId) {
    const others = line.memberIds.filter((id) => id !== auth.id);
    const admins = others.filter((id) => id !== line.teacherId);
    const teacher = others.filter((id) => id === line.teacherId);
    const body = `${auth.name}: ${text ? text : "Sent an attachment"}`;
    const sends = [
      {
        receiverIds: admins,
        chatId: `staff:${line.teacherId}`,
        name:
          line.teacherId === auth.id
            ? (auth.name ?? "Message")
            : resolved.title,
      },
      {
        receiverIds: teacher,
        chatId: `staff:${auth.id}`,
        name: auth.name ?? "Message",
      },
    ];
    for (const send of sends) {
      if (send.receiverIds.length === 0) continue;
      try {
        await notifyChatMessage({
          receiverIds: send.receiverIds,
          title: auth.name,
          body,
          screen: SCREEN.conversation(send.chatId, send.name, false),
          senderId: auth.id,
          docId: resolved.docId,
        });
      } catch (err) {
        // A failed push does not fail the message.
        console.error("[chat] push failed", err);
      }
    }
  } else if (resolved.recipientIds.length > 0) {
    try {
      const screen = SCREEN.conversation(
        chatIdForRecipient(ref, resolved, auth),
        // The recipient's name for the thread: the child, the group, or whoever
        // wrote — not the sender's own name for it.
        resolved.isGroup ? resolved.title : (auth.name ?? "Message"),
        resolved.isGroup,
      );

      await notifyChatMessage({
        receiverIds: resolved.recipientIds,
        /*
         * A group chat is about a child, so it is named after them — which is
         * what the school's own notification list says. A one-to-one chat is
         * named after the person writing.
         */
        title: resolved.isGroup
          ? `New message for ${resolved.title}`
          : auth.name,
        body: `${auth.name}: ${text ? text : "Sent an attachment"}`,
        screen,
        senderId: auth.id,
        docId: resolved.docId,
      });
    } catch (err) {
      // A failed push does not fail the message.
      console.error("[chat] push failed", err);
    }
  }

  return {
    id: id ?? "",
    sender_id: auth.id,
    sender_name: auth.name ?? null,
    sender_image_url: null,
    message: text,
    file_url: fileUrl,
    created_at: new Date().toISOString(),
    is_mine: true,
    edited_at: null,
    deleted_at: null,
    reactions: {},
    reply_to: quote,
    can_edit: true,
    // Just sent — nobody can have read it yet.
    status: "sent",
  };
}

/**
 * Changing an existing message — edit, delete, or reaction.
 *
 * All three go through one place because all three need the same thing: resolve
 * the chat ref to the right Firestore document, and make sure this person is in
 * that chat. Whose message it is and how old it is are decided by the Firestore
 * layer from the document itself, not from what the caller claims.
 */
async function resolveExisting(raw: string, auth: AuthUser) {
  const resolved = await resolve(parseChatRef(raw), auth);
  if (!resolved.docId) {
    throw new ApiError("This conversation is not available yet.", 404);
  }
  return resolved;
}

export async function editMessage(
  raw: string,
  auth: AuthUser,
  messageId: string,
  text: string,
): Promise<ThreadMessage> {
  const resolved = await resolveExisting(raw, auth);
  const result = await editChatMessage(
    resolved.collection,
    resolved.docId!,
    messageId,
    auth.id,
    text,
  );
  if (typeof result === "string") throw mutationError(result);
  return toThreadMessage(result, auth);
}

export async function deleteMessage(
  raw: string,
  auth: AuthUser,
  messageId: string,
): Promise<ThreadMessage> {
  const resolved = await resolveExisting(raw, auth);
  const result = await deleteChatMessage(
    resolved.collection,
    resolved.docId!,
    messageId,
    auth.id,
  );
  if (typeof result === "string") throw mutationError(result);
  return toThreadMessage(result, auth);
}

export async function reactToMessage(
  raw: string,
  auth: AuthUser,
  messageId: string,
  emoji: string,
): Promise<ThreadMessage> {
  const resolved = await resolveExisting(raw, auth);
  const result = await toggleReaction(
    resolved.collection,
    resolved.docId!,
    messageId,
    auth.id,
    emoji,
  );
  if (typeof result === "string") throw mutationError(result);
  return toThreadMessage(result, auth);
}

/**
 * A chat ref's Firestore document id — without creating it.
 *
 * For read-only callers (such as participants), so they do not have to redo all
 * of `resolve`'s plumbing. `null` means this chat's document does not exist
 * yet — not an error, just nothing said so far.
 */
export async function getThreadDocId(
  raw: string,
  auth: AuthUser,
): Promise<string | null> {
  const resolved = await resolve(parseChatRef(raw), auth);
  return resolved.docId;
}

/**
 * One message into many staff members' 1:1 chats.
 *
 * `targets` are the same chat refs the list hands out (`staff:777`,
 * `admin:324`), not ids. That way one call reaches teachers and admins alike
 * without saying which is which; the ref already carries that.
 *
 * Everyone gets the message in their existing chat — no separate "broadcast"
 * thread is created. The reason: to the recipient this should be an ordinary
 * message they can reply to right there. A separate thread would drop replies
 * somewhere else, where the sender would never see them.
 *
 * The file is uploaded once and the same URL goes into every chat.
 */
export async function broadcastToStaff(
  auth: AuthUser,
  targets: string[],
  text: string | null,
  file?: Uploadable | null,
): Promise<number> {
  if (targets.length === 0) return 0;

  const stored = file ? (await saveUpload(file, "message")).path : null;
  const fileUrl = stored ? uploadUrl(stored) : null;

  let sent = 0;
  const seen = new Set<string>();

  for (const raw of targets) {
    if (seen.has(raw)) continue;
    seen.add(raw);
    try {
      const ref = parseChatRef(raw);
      // This path is only for 1:1 staff/admin chats.
      if (ref.kind !== "staff" && ref.kind !== "admin") continue;
      if (Number(ref.id) === auth.id) continue;

      // `create: true` — someone never messaged before gets their chat now.
      const resolved = await resolve(ref, auth, true);
      if (!resolved.docId) continue;

      const id = await appendChatMessage(resolved.collection, resolved.docId, {
        sender_id: auth.id,
        sender_name: auth.name ?? null,
        sender_image_url: null,
        message: text,
        file_url: fileUrl,
      });
      if (!id) continue;
      sent += 1;

      if (resolved.recipientIds.length > 0) {
        try {
          const screen = SCREEN.conversation(
            chatIdForRecipient(ref, resolved, auth),
            auth.name ?? "Message",
            false,
          );
          await notifyChatMessage({
            receiverIds: resolved.recipientIds,
            title: auth.name,
            body: text ? text : "Sent an attachment",
            screen,
            senderId: auth.id,
            docId: resolved.docId,
          });
        } catch (err) {
          // A failed push does not fail the message.
          console.error("[chat] broadcast push failed", err);
        }
      }
    } catch (err) {
      // One failure must not stop the rest — a broadcast means reaching as many
      // as it can.
      console.error(`[chat] broadcast to ${raw} failed`, err);
    }
  }
  return sent;
}

/**
 * Only the chat's "head" — how many messages there are and when the last one
 * arrived.
 *
 * This is a single document read, where the full thread reads ~54 (50 messages +
 * meta + participants + two count queries). In an open chat most checks answer
 * "nothing new", and reading 54 documents for that answer is plain waste —
 * Firestore charges for every read, changed or not.
 *
 * The client asks this and only requests the full thread when `message_count`
 * changes. On an idle chat it is 54x cheaper.
 */
export async function getThreadHead(
  raw: string,
  auth: AuthUser,
): Promise<{ message_count: number; last_activity: string | null }> {
  const resolved = await resolve(parseChatRef(raw), auth);
  if (!resolved.docId) return { message_count: 0, last_activity: null };

  const meta = await getChatMeta(resolved.collection, resolved.docId);
  return {
    message_count: meta?.message_count ?? 0,
    last_activity: meta?.last_message?.created_at ?? null,
  };
}
