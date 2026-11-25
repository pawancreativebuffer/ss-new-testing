import "server-only";

/**
 * Messaging business logic — Direct 1:1 messages (CLAUDE.md §6, Phase 7a). Reproduces the legacy
 * `MessageController` (web + API): a contact list of teachers + parents annotated with the last
 * message and unseen count, a thread between two users, send (text + optional file), and
 * mark-seen.
 *
 * **Message bodies live in Firestore** (`chat` / `admin-chat`) — the same documents the legacy
 * RN app and the Laravel portal read and write. A copy is also written to MySQL `messages`
 * because the legacy contact list and unseen counts still read that table; dropping the mirror
 * would break the old portal. Reads always come from Firestore, so nothing is missing.
 */
import { ROLE } from "@/config/constants";
import { uploadUrl } from "@/lib/format";
import { iso } from "@/lib/serialize";
import {
  appendChatMessage,
  CHAT_COLLECTION,
  findOrCreateDirectChat,
  listChatMessages,
  listParticipantChats,
} from "@/server/firebase/firestore";
import { ApiError } from "@/server/http";
import * as repo from "@/server/repositories/messages.repository";
import { saveUpload, type Uploadable } from "@/server/storage";
import { SCREEN } from "@/features/notifications/lib/notification-screens";
import type { AuthUser } from "@/types";

import { chatRoleName } from "../lib/chat-membership";
import type { SendMessageInput } from "../schemas";
import type { ContactItem, MessageItem, Thread, ThreadHeader } from "../types";
import { notifyChatMessage, seenChat } from "./message-notifications";

function roleName(role: number | null): string {
  return chatRoleName(role);
}

/** Short sender label matching the legacy contact list — Admin · Staff · Parent. */
function senderLabel(role: number | null): string {
  if (role === ROLE.SCHOOL_ADMIN) return "Admin";
  if (role === ROLE.PARENT) return "Parent";
  return "Staff";
}

/** Audience for the contact list — mirrors the legacy Messages tabs / API contact list. */
export type ContactAudience = "all" | "staff" | "admin";

async function contactsForAudience(
  audience: ContactAudience,
): Promise<repo.ContactRow[]> {
  switch (audience) {
    case "staff":
      // Staff Messages tab: teachers + school admins.
      return [
        ...(await repo.teacherContacts()),
        ...(await repo.adminContacts()),
      ];
    case "admin":
      // Admin Messages tab: school admins only.
      return repo.adminContacts();
    case "all":
    default:
      // Legacy API contact list: teachers + parents.
      return [
        ...(await repo.teacherContacts()),
        ...(await repo.parentContacts()),
      ];
  }
}

/** Contacts with last-message preview + unseen count, newest first; scoped by audience. */
export async function listContacts(
  auth: AuthUser,
  search: string | undefined,
  audience: ContactAudience = "all",
): Promise<ContactItem[]> {
  const authId = auth.id;
  const [people, messages] = await Promise.all([
    contactsForAudience(audience),
    repo.messagesInvolving(authId),
  ]);

  // Build per-other-user last message + unseen count from the auth user's messages.
  const last = new Map<
    number,
    {
      message: string | null;
      at: Date | null;
      unseen: number;
      senderId: number | null;
    }
  >();
  for (const m of messages) {
    const sender = m.sender_id != null ? Number(m.sender_id) : null;
    const receiver = m.receiver_id != null ? Number(m.receiver_id) : null;
    const other = sender === authId ? receiver : sender;
    if (other == null) continue;
    const entry = last.get(other) ?? {
      message: null,
      at: null,
      unseen: 0,
      senderId: null,
    };
    // messages are desc-ordered, so the first seen is the latest.
    if (entry.at == null) {
      entry.message = m.message;
      entry.at = m.created_at ?? null;
      entry.senderId = sender;
    }
    if (receiver === authId && sender === other && m.status === 0) {
      entry.unseen += 1;
    }
    last.set(other, entry);
  }

  const merged = new Map<number, ContactItem>();
  for (const c of people) {
    if (c.user_id === authId || merged.has(c.user_id)) continue; // exclude self
    const meta = last.get(c.user_id);
    // The last message was sent either by the current user or by this contact.
    const sentByMe = meta?.senderId === authId;
    const lastSenderName = meta?.message
      ? sentByMe
        ? auth.name
        : c.name
      : null;
    const lastSenderLabel = meta?.message
      ? senderLabel(sentByMe ? auth.role : c.role)
      : null;
    merged.set(c.user_id, {
      user_id: c.user_id,
      name: c.name,
      role: c.role,
      role_name: roleName(c.role),
      image_url: uploadUrl(c.image),
      last_message: meta?.message ?? null,
      last_message_at: iso(meta?.at ?? null),
      last_sender_name: lastSenderName,
      last_sender_label: lastSenderLabel,
      unseen_count: meta?.unseen ?? 0,
      chat_doc_id: null,
      status:
        (meta?.unseen ?? 0) > 0
          ? "unread"
          : meta?.message
            ? "delivered"
            : "none",
    });
  }

  let contacts = [...merged.values()];
  if (search) {
    const q = search.toLowerCase();
    contacts = contacts.filter((c) => (c.name ?? "").toLowerCase().includes(q));
  }
  // Most-recent conversation first; never-messaged contacts after, by name.
  contacts.sort((a, b) => {
    if (a.last_message_at && b.last_message_at)
      return a.last_message_at < b.last_message_at ? 1 : -1;
    if (a.last_message_at) return -1;
    if (b.last_message_at) return 1;
    return (a.name ?? "").localeCompare(b.name ?? "");
  });
  return contacts;
}

/** Contact-list status from the doc-level read counters (legacy tick logic). */
function chatStatus(
  count: number,
  unread: Record<string, number>,
  authId: number,
  hasLast: boolean,
): ContactItem["status"] {
  if (!hasLast) return "none";
  const myRead = unread[String(authId)] ?? 0;
  if (count - myRead > 0) return "unread";
  const vals = Object.values(unread);
  const seenByAll = vals.length > 0 && vals.every((v) => v === count);
  return seenByAll ? "seen" : "delivered";
}

/**
 * Staff / Admin Messages contact list — read from Firestore (legacy `MessageController` index,
 * which lists `chat-dev` / `admin-chat-dev` docs the user participates in, ordered by last
 * activity). Each contact is the other participant; the last message, sender label and seen status
 * come from the doc-level fields. Returns `[]` when Firebase is not configured.
 */
export async function listChatContacts(
  auth: AuthUser,
  audience: "staff" | "admin",
  search?: string,
): Promise<ContactItem[]> {
  const collection =
    audience === "admin" ? CHAT_COLLECTION.admin() : CHAT_COLLECTION.staff();
  const all = await listParticipantChats(collection, auth.id);

  /*
   * One row per person.
   *
   * Legacy data holds several documents for the same pair — seven one-message
   * chats with the same admin, two with one teacher — and each came back as its
   * own row under the same `staff:<id>`, the key the app's list is drawn by. The
   * old app shows a person once. The document kept is the one with the most
   * messages, the same one opening the chat picks, so the row and the thread it
   * opens always agree.
   */
  /* A teacher has one staff chat — with the office — whichever admin each
     document happens to name, so all of theirs are one row. */
  const oneLine =
    audience === "staff" &&
    (auth.role === ROLE.TEACHER || auth.role === ROLE.CUSTOM);
  /* Staff chats are a teacher's line to the office. Documents in that
     collection with no teacher in them — two admins — are left out, as the
     old app leaves them out; admins talk to each other in the admin chat. */
  const office = auth.role === ROLE.SCHOOL_ADMIN;
  const withoutTeacher = (c: (typeof all)[number]) =>
    audience === "staff" && office && c.other_role === ROLE.SCHOOL_ADMIN;
  const keep = new Map<number | null, (typeof all)[number]>();
  for (const c of all) {
    if (withoutTeacher(c)) continue;
    const key = oneLine ? 0 : c.other_id;
    const held = keep.get(key);
    if (!held || c.message_count > held.message_count) keep.set(key, c);
  }
  const kept = new Set(keep.values());
  /* People deleted since the chat was written are dropped — the document still
     names them, but they can no longer be messaged. A teacher's one office line
     is kept whichever admin it names — it reaches every admin, not that one. */
  const live = await repo.liveUserIds([
    ...new Set(
      all.map((c) => c.other_id).filter((n): n is number => n != null),
    ),
  ]);
  const chats = all.filter(
    (c) =>
      kept.has(c) && (oneLine || (c.other_id != null && live.has(c.other_id))),
  );

  let contacts: ContactItem[] = chats.map((c) => {
    const last = c.last_message;
    const sentByMe = last?.sender_id === auth.id;
    return {
      user_id: c.other_id ?? 0,
      name: c.other_name,
      role: c.other_role,
      role_name: roleName(c.other_role),
      image_url: c.other_image_url,
      last_message: last?.message ?? (last?.file_url ? "Media File" : null),
      last_message_at: last?.created_at ?? null,
      last_sender_name: last
        ? (last.sender_name ?? (sentByMe ? auth.name : c.other_name))
        : null,
      last_sender_label: last
        ? senderLabel(sentByMe ? auth.role : c.other_role)
        : null,
      unseen_count: Math.max(
        c.message_count - (c.unread_messages[String(auth.id)] ?? 0),
        0,
      ),
      chat_doc_id: c.doc_id,
      status: chatStatus(
        c.message_count,
        c.unread_messages,
        auth.id,
        last != null,
      ),
    };
  });

  if (search) {
    const q = search.toLowerCase();
    contacts = contacts.filter((c) => (c.name ?? "").toLowerCase().includes(q));
  }
  return contacts; // already ordered by last activity (Firestore query)
}

export type ChatAudience = "staff" | "admin";

/** Audience ke hisaab se Firestore collection — legacy `chat` vs `admin-chat`. */
function collectionFor(audience: ChatAudience): string {
  return audience === "admin"
    ? CHAT_COLLECTION.admin()
    : CHAT_COLLECTION.staff();
}

/** The `users` array on a Firestore chat doc — the same shape the legacy app writes. */
function participant(user: {
  id: number;
  name: string | null;
  role: number | null;
  image: string | null;
}) {
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    image_url: uploadUrl(user.image) ?? "",
  };
}

/**
 * The chat document between two users, created if it does not exist.
 *
 * The legacy app and the web both read and write this same document, so a new
 * one keeps the same `user_ids` + `users` shape.
 */
async function resolveDirectChat(
  auth: AuthUser,
  otherId: number,
  audience: ChatAudience,
): Promise<{
  collection: string;
  docId: string | null;
  other: Awaited<ReturnType<typeof repo.findUser>>;
}> {
  const other = await repo.findUser(otherId);
  if (!other)
    return { collection: collectionFor(audience), docId: null, other: null };

  const collection = collectionFor(audience);
  const docId = await findOrCreateDirectChat(
    collection,
    [auth.id, otherId],
    [
      participant({
        id: auth.id,
        name: auth.name ?? null,
        role: auth.role ?? null,
        image: null,
      }),
      participant({
        id: Number(other.id),
        name: other.name,
        role: other.role,
        image: other.image,
      }),
    ],
  );
  return { collection, docId, other };
}

/**
 * The thread with one user; opening it marks their messages seen.
 *
 * Messages come from **Firestore**, not MySQL. The old RN app and the Laravel
 * portal both write to Firestore, so MySQL holds only what the web sent.
 * Reading MySQL showed a partial thread with the older history missing.
 */
export async function getChatThread(
  auth: AuthUser,
  otherId: number,
  audience: ChatAudience = "staff",
): Promise<Thread | null> {
  const { collection, docId, other } = await resolveDirectChat(
    auth,
    otherId,
    audience,
  );
  if (!other) return null;

  // The old web thread shows everything at once, so ask for a large page here.
  // The app's screen paginates through `chat-thread.service` instead.
  const rows = docId
    ? (await listChatMessages(collection, docId, 200)).messages
    : [];
  if (docId) await seenChat(collection, docId, auth.id);
  // Mark the legacy MySQL mirror seen too, so the old portal's badges stay
  // correct.
  await repo.markThreadSeen(auth.id, otherId);

  const messages: MessageItem[] = rows.map((m) => ({
    id: m.id,
    sender_id: m.sender_id,
    receiver_id: m.sender_id === auth.id ? otherId : auth.id,
    message: m.message,
    file_url: m.file_url,
    status: 1,
    created_at: m.created_at,
    is_mine: m.sender_id === auth.id,
    sender_name: m.sender_name,
    sender_image_url: null,
  }));

  const contact: ThreadHeader = {
    user_id: Number(other.id),
    name: other.name,
    role: other.role,
    role_name: roleName(other.role),
    image_url: uploadUrl(other.image),
  };
  return { contact, messages };
}

/**
 * Send a direct message.
 *
 * **Firestore is the source of truth** — the old app and the Laravel portal read
 * from it. A copy also goes to MySQL because the legacy contact list and unseen
 * count are still built from the `messages` table; dropping that mirror would
 * break the old portal.
 */
export async function sendChatMessage(
  input: SendMessageInput,
  sender: AuthUser,
  audience: ChatAudience = "staff",
  file?: Uploadable | null,
): Promise<MessageItem> {
  const { collection, docId, other } = await resolveDirectChat(
    sender,
    input.receiver_id,
    audience,
  );
  if (!other)
    throw new ApiError(
      "We could not find that account. It may have been removed.",
      404,
    );

  const fileName = file ? (await saveUpload(file, "message")).path : null;
  const storedName = fileName ? fileName.replace(/^message\//, "") : null;
  const fileUrl = storedName ? uploadUrl(`message/${storedName}`) : null;
  const now = new Date();

  const messageId = docId
    ? await appendChatMessage(collection, docId, {
        sender_id: sender.id,
        sender_name: sender.name ?? null,
        sender_image_url: null,
        message: input.message ? input.message : null,
        file_url: fileUrl,
      })
    : null;

  // MySQL mirror — legacy surfaces build their contact list from this.
  const row = await repo.createMessage({
    sender_id: BigInt(sender.id),
    receiver_id: BigInt(input.receiver_id),
    message: input.message ? input.message : null,
    file_name: storedName,
    sender_rolename: roleName(sender.role),
    receiver_rolename: roleName(other.role ?? null),
    status: 0,
    created_at: now,
    updated_at: now,
  });

  // Push the new message to the recipient's devices (legacy `sendMessageNotification`).
  try {
    const screen = SCREEN.conversation(
      // The chat the message went into, not the writer's role — see
      // `chatIdForRecipient`.
      `${audience}:${sender.id}`,
      sender.name ?? "Message",
      false,
    );
    await notifyChatMessage({
      receiverIds: [input.receiver_id],
      title: sender.name,
      body: input.message ? input.message : "Sent an attachment",
      screen,
      senderId: sender.id,
      docId,
    });
  } catch (err) {
    console.error("[messaging] FCM push failed", err);
  }

  return {
    id: messageId ?? String(row.id),
    sender_id: sender.id,
    receiver_id: input.receiver_id,
    message: input.message ?? null,
    file_url: fileUrl,
    status: 0,
    created_at: now.toISOString(),
    is_mine: true,
    sender_name: sender.name ?? null,
    sender_image_url: null,
  };
}

/** Mark a contact's messages to the current user as seen (legacy `seenStatus`). */
export async function markSeen(authId: number, fromUserId: number) {
  await repo.markThreadSeen(authId, fromUserId);
}
