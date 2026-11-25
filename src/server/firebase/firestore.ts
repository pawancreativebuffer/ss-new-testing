import "server-only";

/**
 * Firestore chat access (Phase 9) — port of the legacy `FirestoreService`. The legacy app keeps
 * group / staff-group / direct message *bodies* in Firestore, keyed by the `conversation_id` /
 * `group_uuid` stored in MySQL (CLAUDE.md §6, Phase 7b/7c); MySQL holds only the conversation /
 * membership metadata. Each chat type lives in its own collection (legacy `*-dev` collections),
 * configured via env. This wrapper reads/writes a document's `messages` subcollection. Every call
 * is a safe no-op (empty result) when Firebase is not configured.
 */
import {
  FieldValue,
  getFirestore,
  Timestamp,
  type Firestore,
} from "firebase-admin/firestore";

import { env } from "@/config/env";

import { getFirebaseApp } from "./admin";

/** Chat-type → Firestore collection (env-configurable; legacy `*-dev` in dev). */
export const CHAT_COLLECTION = {
  /** Per-kid group conversation (`conversation_group.group_uuid`). */
  group: () => env.FIREBASE_GROUP_CHAT_COLLECTION,
  /** Private 1:1 parent conversation (`conversations.conversation_id`). */
  conversation: () => env.FIREBASE_CONVERSATION_COLLECTION,
  /** Staff group (`staff_groups.conversation_id`). */
  staffGroup: () => env.FIREBASE_STAFF_GROUP_CHAT_COLLECTION,
  /** Admin chat. */
  admin: () => env.FIREBASE_ADMIN_CHAT_COLLECTION,
  /** Direct staff chat. */
  staff: () => env.FIREBASE_STAFF_CHAT_COLLECTION,
} as const;

function getDb(): Firestore | null {
  const app = getFirebaseApp();
  return app ? getFirestore(app) : null;
}

export interface ChatMessage {
  id: string;
  sender_id: number | null;
  sender_name: string | null;
  message: string | null;
  file_url: string | null;
  created_at: string | null;
  /** Set once the sender edits the message; null if never edited. */
  edited_at: string | null;
  /** Set on a soft delete — the body is cleared but the message stays in place. */
  deleted_at: string | null;
  /** emoji → the user ids that reacted with it. */
  reactions: Record<string, number[]>;
  /** The message this one answers — a stored snapshot, not a live lookup. */
  reply_to: ReplyQuote | null;
}

/**
 * The quoted message carried on a reply.
 *
 * It is a copy taken at send time, not a pointer resolved on read: the original
 * can be edited or deleted later, and a chat should keep showing what was
 * actually being answered — the same thing WhatsApp does. It also means a reply
 * costs no extra read when the thread is loaded.
 *
 * The field names are the legacy app's (`replyTo.messageId`, `senderImg`, …),
 * because that app is live on this same Firestore and both have to render each
 * other's replies.
 */
export interface ReplyQuote {
  message_id: string | null;
  sender_id: number | null;
  sender_name: string | null;
  sender_image_url: string | null;
  text: string | null;
  file_url: string | null;
  file_type: string | null;
}

/** Reads the legacy `replyTo` object; anything malformed is treated as absent. */
function parseReplyTo(value: unknown): ReplyQuote | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  const str = (v: unknown): string | null =>
    typeof v === "string" && v.trim() !== "" ? v : null;
  const num = (v: unknown): number | null => {
    const n = typeof v === "number" ? v : Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const quote: ReplyQuote = {
    message_id: str(r.messageId),
    sender_id: num(r.senderId),
    sender_name: str(r.senderName),
    sender_image_url: str(r.senderImg),
    text: str(r.text),
    file_url: str(r.file_url),
    file_type: str(r.file_type),
  };
  // A quote with nothing to show is not worth rendering an empty bar for.
  return quote.message_id || quote.text || quote.file_url ? quote : null;
}

/**
 * Reaction maps are user-writable, so treat whatever is in the document as
 * untrusted: keep only string keys holding arrays of numeric ids, and drop
 * everything else rather than letting a malformed map break the whole thread.
 */
function parseReactions(value: unknown): Record<string, number[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, number[]> = {};
  for (const [emoji, ids] of Object.entries(value as Record<string, unknown>)) {
    if (!Array.isArray(ids)) continue;
    const users = ids
      .map((v) => (typeof v === "number" ? v : Number(v)))
      .filter((v) => Number.isFinite(v));
    if (users.length > 0) out[emoji] = [...new Set(users)];
  }
  return out;
}

/**
 * The legacy app's own file-type buckets, from the extension.
 *
 * A quote stores this alongside the url so a reply to a photo can say "Photo"
 * without fetching anything. Kept identical to the old app's `getFileType` so
 * both render the same word for the same file.
 */
export function fileTypeOf(url: string | null): string | null {
  if (!url) return null;
  const ext = (url.split("?")[0] ?? "").split(".").pop()?.toLowerCase() ?? "";
  if (["jpg", "jpeg", "png", "gif", "heic", "webp"].includes(ext))
    return "image";
  if (["mp4", "mov", "avi", "wmv"].includes(ext)) return "video";
  if (["mp3", "wav", "aac", "m4a"].includes(ext)) return "audio";
  if (["zip", "rar", "tar"].includes(ext)) return "zip";
  if (ext === "pdf") return "pdf";
  if (["doc", "docx"].includes(ext)) return "doc";
  if (["xls", "xlsx"].includes(ext)) return "excel";
  return "file";
}

/**
 * One message by id, for building a reply's quote.
 *
 * The quote is assembled on the server from the real message rather than taken
 * from the client: the caller could otherwise put any words in someone else's
 * mouth, and the quote is the part everyone reads as "they said this".
 */
export async function getChatMessage(
  collection: string,
  docId: string,
  messageId: string,
): Promise<ChatMessage | null> {
  const db = getDb();
  if (!db || !docId || !messageId) return null;
  const snap = await db
    .collection(collection)
    .doc(docId)
    .collection("messages")
    .doc(messageId)
    .get();
  if (!snap.exists) return null;
  return parseMessage(snap.id, snap.data() ?? {});
}

/** Document-level chat metadata the legacy contact lists read (CLAUDE.md §6). */
export interface ChatMeta {
  last_message: ChatMessage | null;
  message_count: number;
  /** Per-user read counter (`unreadMessages.{userId} = messagesReadByThatUser`). */
  unread_messages: Record<string, number>;
}

function toIso(value: unknown): string | null {
  if (value && typeof value === "object" && "toDate" in value) {
    return (value as { toDate(): Date }).toDate().toISOString();
  }
  return typeof value === "string" ? value : null;
}

/**
 * Parse a legacy message map into a flat ChatMessage. The legacy stores the sender as a nested
 * `user: { _id, name }` object (Blade web SDK), so flatten it here.
 */
function parseMessage(id: string, data: Record<string, unknown>): ChatMessage {
  const user = (data.user ?? {}) as Record<string, unknown>;
  const rawId = user._id ?? data.sender_id;
  const senderId =
    typeof rawId === "number"
      ? rawId
      : typeof rawId === "string" &&
          rawId.trim() !== "" &&
          !isNaN(Number(rawId))
        ? Number(rawId)
        : null;
  const senderName =
    typeof user.name === "string"
      ? user.name
      : typeof data.sender_name === "string"
        ? data.sender_name
        : null;
  // The legacy uses `message` in some collections and `text` in others (staff/admin chat).
  const text =
    typeof data.message === "string"
      ? data.message
      : typeof data.text === "string"
        ? data.text
        : null;
  /*
   * A deletion from the old app.
   *
   * That app marks a message `isDeleted` with a `deletedAt` and leaves its text
   * and file where they were, hiding them only on its own screen. Read as it
   * stood, a message somebody took back there came through here in full. It is
   * treated exactly like one deleted here: the placeholder, no file, no quote.
   */
  const deletedInOldApp = data.isDeleted === true;
  const deletedAt =
    toIso(data.deleted_at) ??
    (deletedInOldApp
      ? (toIso(data.deletedAt) ??
        toIso(data.created_at) ??
        new Date(0).toISOString())
      : null);
  return {
    id,
    sender_id: senderId,
    sender_name: senderName,
    message: deletedInOldApp ? DELETED_MESSAGE_TEXT : text,
    file_url: deletedInOldApp
      ? null
      : typeof data.file_url === "string"
        ? data.file_url
        : null,
    created_at: toIso(data.created_at),
    /* The old app marks an edit `isEdited` with an `editedAt`, so a message
       changed there read here as never touched. */
    edited_at:
      toIso(data.edited_at) ??
      (data.isEdited === true
        ? (toIso(data.editedAt) ??
          toIso(data.created_at) ??
          new Date(0).toISOString())
        : null),
    deleted_at: deletedAt,
    reactions: parseReactions(data.reactions),
    reply_to: deletedInOldApp ? null : parseReplyTo(data.replyTo),
  };
}

/** One 1:1 chat the user participates in (legacy staff/admin contact list from Firestore). */
export interface ParticipantChat {
  doc_id: string;
  other_id: number | null;
  other_name: string | null;
  other_image_url: string | null;
  other_role: number | null;
  last_message: ChatMessage | null;
  message_count: number;
  unread_messages: Record<string, number>;
}

function toNum(v: unknown): number | null {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "" && !isNaN(Number(v)))
    return Number(v);
  return null;
}

/**
 * The 1:1 chats a user participates in (legacy Staff/Admin Messages contact list). Each doc in the
 * collection carries a `users` participant array + doc-level `last_message`/`message_count`/
 * `unreadMessages`. Ordered by `last_message.created_at` desc, so empty chats are excluded —
 * matching the legacy `onSnapshot(query(coll, orderBy("last_message.created_at","desc")))`.
 */
export async function listParticipantChats(
  collection: string,
  authId: number,
): Promise<ParticipantChat[]> {
  const db = getDb();
  if (!db) return [];
  const snap = await db
    .collection(collection)
    .orderBy("last_message.created_at", "desc")
    .get();
  const out: ParticipantChat[] = [];
  for (const doc of snap.docs) {
    const data = doc.data() as Record<string, unknown>;
    const users = Array.isArray(data.users)
      ? (data.users as Record<string, unknown>[])
      : [];
    if (users.length === 0) continue;
    /*
     * Membership is `user_ids`, not `users`.
     *
     * A staff chat lists every school admin in `user_ids` but only the admin
     * who opened it and the teacher in `users` — `users` is who to draw, not
     * who is in it. Reading `users` alone left the chat with the one admin who
     * started it: the other admins lost it from their list and their "New
     * message" sheet, while the old app, which reads `user_ids`, showed it to
     * all of them.
     */
    const members = new Set<number>();
    const addMember = (v: unknown) => {
      const n = toNum(v);
      if (n != null) members.add(n);
    };
    if (Array.isArray(data.user_ids)) data.user_ids.forEach(addMember);
    if (Array.isArray(data.members_ids)) data.members_ids.forEach(addMember);
    users.forEach((u) => addMember(u.id));
    if (!members.has(authId)) continue;
    // Pick the contact to display: the other participant, preferring a non-admin (the teacher)
    // since staff-chat docs bundle every school admin alongside the one teacher.
    const others = users.filter((u) => toNum(u.id) !== authId);
    const other =
      others.find((u) => {
        const r = toNum(u.role);
        return r !== 1 && r !== 5;
      }) ??
      others[0] ??
      users[0];
    const lastRaw = data.last_message as Record<string, unknown> | undefined;
    const last =
      lastRaw && (lastRaw.message || lastRaw.text || lastRaw.file_url)
        ? parseMessage(doc.id, lastRaw)
        : null;
    const unread =
      data.unreadMessages && typeof data.unreadMessages === "object"
        ? (data.unreadMessages as Record<string, number>)
        : {};
    out.push({
      doc_id: doc.id,
      other_id: other ? toNum(other.id) : null,
      other_name: other && typeof other.name === "string" ? other.name : null,
      other_image_url:
        other && typeof other.user_image === "string"
          ? other.user_image
          : other && typeof other.image_url === "string"
            ? other.image_url
            : null,
      other_role: other ? toNum(other.role) : null,
      last_message: last,
      message_count:
        typeof data.message_count === "number" ? data.message_count : 0,
      unread_messages: unread,
    });
  }
  return out;
}

/**
 * The most recent `limit` messages in a chat document's `messages` subcollection, returned
 * oldest-first for display. Fetches newest-first then reverses, so long threads (e.g. 200+
 * messages) show the latest messages — including ones just sent — instead of ancient history.
 */
/**
 * One page of a chat's messages, newest page first.
 *
 * `before` is the `created_at` of the oldest message the caller already has;
 * everything strictly older than it comes back. Paging matters here beyond
 * performance: these chats carry years of history that predates this app, and a
 * fixed cap would quietly put the older half out of reach — from the user's
 * side that is indistinguishable from having lost it.
 *
 * `has_more` is answered by asking for one extra row rather than by counting,
 * so the caller never has to guess whether an exactly-full page means the end.
 */
export async function listChatMessages(
  collection: string,
  docId: string,
  limit = 50,
  before?: string | null,
): Promise<{
  messages: ChatMessage[];
  has_more: boolean;
  /**
   * The position of this page's oldest message (1 = the chat's very first).
   *
   * Ticks are built from it: the doc only carries a "how many each has read"
   * counter, so we have to know which number a message is in the chat.
   */
  first_index: number;
}> {
  const db = getDb();
  if (!db || !docId) return { messages: [], has_more: false, first_index: 0 };

  let query = db
    .collection(collection)
    .doc(docId)
    .collection("messages")
    .orderBy("created_at", "desc");

  if (before) {
    const at = new Date(before);
    if (!Number.isNaN(at.getTime())) {
      query = query.where("created_at", "<", Timestamp.fromDate(at));
    }
  }

  const snap = await query.limit(limit + 1).get();
  const hasMore = snap.docs.length > limit;
  const page = hasMore ? snap.docs.slice(0, limit) : snap.docs;

  /**
   * Which number the page's first message is in the whole chat.
   *
   * For older pages this requires counting how many messages are newer than the
   * page. It is an aggregation query — cheaper than fetching the messages, and
   * without it the ticks on older messages would be guesswork.
   */
  let newer = 0;
  if (before) {
    const at = new Date(before);
    if (!Number.isNaN(at.getTime())) {
      const agg = await db
        .collection(collection)
        .doc(docId)
        .collection("messages")
        .where("created_at", ">=", Timestamp.fromDate(at))
        .count()
        .get();
      newer = agg.data().count;
    }
  }
  const total = (
    await db
      .collection(collection)
      .doc(docId)
      .collection("messages")
      .count()
      .get()
  ).data().count;

  return {
    // Reverse to ascending (oldest → newest) for the chat view.
    messages: page.map((d) => parseMessage(d.id, d.data())).reverse(),
    has_more: hasMore,
    first_index: Math.max(total - newer - page.length + 1, 1),
  };
}

/**
 * The chat document's metadata — its `last_message` (used for the contact-list preview), total
 * `message_count`, and per-user read map. Mirrors the legacy doc-level fields. Null when the
 * document doesn't exist / Firebase is off.
 */
export async function getChatMeta(
  collection: string,
  docId: string,
): Promise<ChatMeta | null> {
  const db = getDb();
  if (!db || !docId) return null;
  const doc = await db.collection(collection).doc(docId).get();
  if (!doc.exists) return null;
  const data = doc.data() as Record<string, unknown>;
  const lastRaw = data.last_message as Record<string, unknown> | undefined;
  const last =
    lastRaw && (lastRaw.message || lastRaw.file_url || lastRaw.user)
      ? parseMessage(doc.id, lastRaw)
      : null;
  const unread =
    data.unreadMessages && typeof data.unreadMessages === "object"
      ? (data.unreadMessages as Record<string, number>)
      : {};
  return {
    last_message: last,
    message_count:
      typeof data.message_count === "number" ? data.message_count : 0,
    unread_messages: unread,
  };
}

/**
 * Append a message in the legacy shape (nested `user`, `seen`) to a chat document's `messages`
 * subcollection AND update the document-level `last_message` / `message_count` / `unreadMessages`
 * so the contact lists update — matching the Blade web SDK writes. Returns the new id or null.
 */
export async function appendChatMessage(
  collection: string,
  docId: string,
  payload: {
    sender_id: number;
    sender_name?: string | null;
    sender_image_url?: string | null;
    message?: string | null;
    file_url?: string | null;
    /** The message being answered, already resolved by the caller. */
    reply_to?: ReplyQuote | null;
  },
): Promise<string | null> {
  const db = getDb();
  if (!db || !docId) return null;

  const quote = payload.reply_to ?? null;
  const message = {
    // Write both `message` and `text`: the legacy reads `text` in the staff/admin contact lists
    // and `message` in the group/conversation ones — populate both so the PHP app renders it.
    message: payload.message ?? null,
    text: payload.message ?? null,
    file_url: payload.file_url ?? null,
    seen: false,
    created_at: FieldValue.serverTimestamp(),
    user: {
      _id: payload.sender_id,
      name: payload.sender_name ?? null,
      avatar: payload.sender_image_url ?? null,
      image_url: payload.sender_image_url ?? "",
    },
    /**
     * Written under the legacy app's own key and field names.
     *
     * That app is live on this same Firestore, so a reply sent from here has to
     * render there and the other way round. The key is left off entirely when
     * there is no reply — an empty object would make every message look like one.
     */
    ...(quote
      ? {
          replyTo: {
            messageId: quote.message_id,
            senderId: quote.sender_id,
            senderName: quote.sender_name,
            senderImg: quote.sender_image_url,
            text: quote.text,
            file_url: quote.file_url,
            file_type: quote.file_type,
          },
        }
      : {}),
  };

  const chatRef = db.collection(collection).doc(docId);
  const ref = await chatRef.collection("messages").add(message);

  // Update the doc-level contact-list fields. The sender's own read count keeps pace so the
  // message never shows as unread to themselves (legacy `unreadMessages.{authId}` increment).
  const snap = await chatRef.get();
  if (snap.exists) {
    await chatRef.update({
      last_message: message,
      message_count: FieldValue.increment(1),
      [`unreadMessages.${payload.sender_id}`]: FieldValue.increment(1),
    });
  } else {
    await chatRef.set(
      {
        last_message: message,
        message_count: 1,
        unreadMessages: { [payload.sender_id]: 1 },
      },
      { merge: true },
    );
  }
  return ref.id;
}

/**
 * Participant user ids of a chat document (for push notifications), excluding `excludeId`. Unions
 * every place the legacy stores members: `user_ids` (1:1), `members_ids`/`members`, the `users`
 * array, and the `unreadMessages` keys.
 */
/**
 * Who is in a chat document, from whichever field holds it.
 *
 * Four shapes are in use. `users` and `members` are written by the screens that
 * create a conversation outright; `user_ids` and `members_ids` by the legacy
 * portal; and `unreadMessages` has a key for everybody who has written in the
 * thread or opened it, which for a group or a family conversation is the only
 * record there is. Reading one of them is how a whole class of chats comes back
 * empty.
 */
function participantIds(data: Record<string, unknown>): number[] {
  const ids = new Set<number>();
  const add = (v: unknown) => {
    const n = toNum(v);
    if (n != null) ids.add(n);
  };
  if (Array.isArray(data.user_ids)) data.user_ids.forEach(add);
  if (Array.isArray(data.members_ids)) data.members_ids.forEach(add);
  if (Array.isArray(data.users))
    (data.users as Record<string, unknown>[]).forEach((u) => add(u?.id));
  if (Array.isArray(data.members))
    (data.members as Record<string, unknown>[]).forEach((m) =>
      add(m?.staff_id ?? m?.user_id ?? m?.id),
    );
  if (data.unreadMessages && typeof data.unreadMessages === "object")
    Object.keys(data.unreadMessages as Record<string, unknown>).forEach(add);
  return [...ids];
}

export async function chatRecipients(
  collection: string,
  docId: string,
  excludeId: number,
): Promise<number[]> {
  const db = getDb();
  if (!db || !docId) return [];
  const doc = await db.collection(collection).doc(docId).get();
  if (!doc.exists) return [];
  const ids = new Set(participantIds(doc.data() as Record<string, unknown>));
  ids.delete(excludeId);
  return [...ids];
}

/** Mark a chat fully read for one user (legacy seen reset): `unreadMessages.{userId} = count`. */
export async function markChatSeen(
  collection: string,
  docId: string,
  userId: number,
): Promise<void> {
  const db = getDb();
  if (!db || !docId) return;
  const ref = db.collection(collection).doc(docId);
  const snap = await ref.get();
  if (!snap.exists) return;
  const data = snap.data() as Record<string, unknown>;
  const count = typeof data.message_count === "number" ? data.message_count : 0;
  await ref.update({ [`unreadMessages.${userId}`]: count });
}

/**
 * Find an existing 1:1 chat by its exact participant set, else create it (legacy `createNewChat`
 * find-or-create on `user_ids`). `users` is the participant objects; `extra` carries
 * `admin_ids`/`teacher_id`. Returns the chat document id (or null when Firebase is off).
 */
export async function findOrCreateDirectChat(
  collection: string,
  userIds: number[],
  users: Record<string, unknown>[],
  extra: Record<string, unknown> = {},
): Promise<string | null> {
  const db = getDb();
  if (!db || userIds.length === 0) return null;
  const sorted = [...new Set(userIds)].sort((a, b) => a - b);
  // Firestore array-contains-any takes ≤10 values; chats never exceed that.
  const snap = await db
    .collection(collection)
    .where("user_ids", "array-contains-any", sorted.slice(0, 10))
    .get();
  for (const d of snap.docs) {
    const raw = (d.data() as Record<string, unknown>).user_ids;
    if (!Array.isArray(raw)) continue;
    const docIds = raw
      .map((v) => toNum(v))
      .filter((n): n is number => n != null)
      .sort((a, b) => a - b);
    if (
      docIds.length === sorted.length &&
      docIds.every((id, i) => id === sorted[i])
    ) {
      return d.id;
    }
  }
  const ref = await db.collection(collection).add({
    user_ids: sorted,
    users,
    ...extra,
    last_message: {
      text: "",
      message: "",
      seen: false,
      created_at: FieldValue.serverTimestamp(),
    },
    created_at: FieldValue.serverTimestamp(),
  });
  return ref.id;
}

/**
 * Text shown in place of a deleted message.
 *
 * The body is cleared rather than tombstoned-and-hidden, because the legacy
 * Laravel portal reads these same documents and has no idea what `deleted_at`
 * means — leaving the original text there would mean "deleted" only in this app.
 * Writing a readable placeholder keeps both surfaces honest; `deleted_at` is
 * what lets our own clients style it differently.
 */
export const DELETED_MESSAGE_TEXT = "This message was deleted";

/** How long after sending a message may still be edited. */
export const EDIT_WINDOW_MS = 15 * 60 * 1000;

export type MessageMutationError =
  | "not_found"
  | "not_yours"
  | "too_old"
  | "deleted"
  | "unavailable";

/**
 * Rewrite the document's `last_message` from whatever is actually newest.
 *
 * Editing or deleting the most recent message would otherwise leave the chat
 * list showing the old text — `last_message` is a denormalised copy with no id,
 * so there is no way to tell whether it refers to the message that just
 * changed. Re-reading the newest one is a single query and always correct.
 */
/**
 * Stamps the chat document so the realtime listener notices.
 *
 * A reaction, an edit or a delete lives on a message inside the `messages`
 * subcollection — the chat document itself never changes, so the socket server,
 * which watches chat documents, saw nothing and the change reached other people
 * only when they reopened the chat.
 *
 * `last_updated` is the legacy portal's own field, so this writes what already
 * exists rather than inventing a parallel one.
 */
async function touchChat(
  db: Firestore,
  collection: string,
  docId: string,
): Promise<void> {
  try {
    await db
      .collection(collection)
      .doc(docId)
      .update({ last_updated: FieldValue.serverTimestamp() });
  } catch {
    // The stamp is only a nudge for the listener — never fail the change over it.
  }
}

async function refreshLastMessage(
  db: Firestore,
  collection: string,
  docId: string,
): Promise<void> {
  const snap = await db
    .collection(collection)
    .doc(docId)
    .collection("messages")
    .orderBy("created_at", "desc")
    .limit(1)
    .get();
  const newest = snap.docs[0];
  if (!newest) return;
  await db
    .collection(collection)
    .doc(docId)
    .update({ last_message: newest.data() });
}

/**
 * Edit a message you sent, inside the edit window.
 *
 * Ownership and the time limit are checked here, against the stored document —
 * not against anything the caller sent. A client that lies about who it is or
 * how old the message is gets the same answer as an honest one.
 */
export async function editChatMessage(
  collection: string,
  docId: string,
  messageId: string,
  senderId: number,
  text: string,
): Promise<ChatMessage | MessageMutationError> {
  const db = getDb();
  if (!db || !docId) return "unavailable";

  const ref = db
    .collection(collection)
    .doc(docId)
    .collection("messages")
    .doc(messageId);
  const snap = await ref.get();
  if (!snap.exists) return "not_found";

  const data = snap.data() as Record<string, unknown>;
  const existing = parseMessage(snap.id, data);
  if (existing.sender_id !== senderId) return "not_yours";
  if (existing.deleted_at) return "deleted";

  const sentAt = existing.created_at ? Date.parse(existing.created_at) : NaN;
  if (Number.isFinite(sentAt) && Date.now() - sentAt > EDIT_WINDOW_MS) {
    return "too_old";
  }

  // `message` and `text` both, for the same reason appendChatMessage writes both.
  await ref.update({
    message: text,
    text,
    edited_at: FieldValue.serverTimestamp(),
  });
  await refreshLastMessage(db, collection, docId);
  await touchChat(db, collection, docId);

  const after = await ref.get();
  return parseMessage(after.id, after.data() ?? {});
}

/**
 * Soft-delete a message you sent.
 *
 * The document stays where it is so the conversation keeps its shape and the
 * unread counters stay consistent; only the body goes. Hard-deleting would
 * shift every count that the legacy portal derives from `message_count`.
 */
export async function deleteChatMessage(
  collection: string,
  docId: string,
  messageId: string,
  senderId: number,
): Promise<ChatMessage | MessageMutationError> {
  const db = getDb();
  if (!db || !docId) return "unavailable";

  const ref = db
    .collection(collection)
    .doc(docId)
    .collection("messages")
    .doc(messageId);
  const snap = await ref.get();
  if (!snap.exists) return "not_found";

  const existing = parseMessage(snap.id, snap.data() ?? {});
  if (existing.sender_id !== senderId) return "not_yours";
  if (existing.deleted_at) {
    return existing;
  }

  await ref.update({
    message: DELETED_MESSAGE_TEXT,
    text: DELETED_MESSAGE_TEXT,
    file_url: null,
    reactions: {},
    deleted_at: FieldValue.serverTimestamp(),
  });
  await refreshLastMessage(db, collection, docId);
  await touchChat(db, collection, docId);

  const after = await ref.get();
  return parseMessage(after.id, after.data() ?? {});
}

/**
 * Adding, removing, or changing one user's reaction.
 *
 * **A user has at most one reaction per message.** Picking a new emoji drops
 * their old one automatically, and picking the same emoji again removes the
 * reaction entirely.
 *
 * The rule is enforced here, not in the clients — otherwise it would have to be
 * written twice (web and app) and one day the two would differ. What is in
 * Firestore is the truth, and reactions that came from the legacy portal get
 * cleaned up by the same rule.
 *
 * `reactions: { "👍": [3, 41] }` — a small map on the message, not a
 * subcollection: reactions are always read together with the message and never
 * on their own, so a subcollection would only add a read.
 *
 * The transaction is necessary — without it two people reacting at once would
 * erase each other's entry.
 */
export async function toggleReaction(
  collection: string,
  docId: string,
  messageId: string,
  userId: number,
  emoji: string,
): Promise<ChatMessage | MessageMutationError> {
  const db = getDb();
  if (!db || !docId) return "unavailable";

  const ref = db
    .collection(collection)
    .doc(docId)
    .collection("messages")
    .doc(messageId);

  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return "not_found" as const;

    const data = snap.data() ?? {};
    if (toIso(data.deleted_at)) return "deleted" as const;

    const reactions = parseReactions(data.reactions);
    const hadSame = (reactions[emoji] ?? []).includes(userId);

    /**
     * Remove this user from every emoji first.
     *
     * That enforces "one user, one reaction" by itself: picking a new emoji
     * leaves no old one behind, and where older data holds two reactions from
     * the same person, they are cleaned up the first time it is touched.
     */
    for (const [key, ids] of Object.entries(reactions)) {
      const left = ids.filter((id) => id !== userId);
      // Leaving an empty array behind would keep an emoji with no count in the list.
      if (left.length > 0) reactions[key] = left;
      else delete reactions[key];
    }

    // The same emoji again — that meant remove, so nothing is added back.
    if (!hadSame) {
      reactions[emoji] = [...(reactions[emoji] ?? []), userId];
    }

    tx.update(ref, { reactions });
    return "ok" as const;
  });

  if (result !== "ok") return result;

  await touchChat(db, collection, docId);

  const after = await ref.get();
  return parseMessage(after.id, after.data() ?? {});
}

/**
 * A chat's real participants — only the people recorded on the document.
 *
 * Deliberately different from `chatRecipients`. That one is for sending pushes,
 * where being generous is fine: an extra notification harms nobody. It also
 * counts the keys of `unreadMessages` — and that map is a counter, not a
 * membership list. Older data holds ids there for people who were never in the
 * chat (one doc even has `"undefined"`).
 *
 * "Who is in this chat" has to be exact — a wrong name there claims that person
 * is reading your messages. So this looks only at the place where the legacy
 * app writes membership.
 */
export async function chatParticipantIds(
  collection: string,
  docId: string,
): Promise<number[]> {
  const db = getDb();
  if (!db || !docId) return [];
  const doc = await db.collection(collection).doc(docId).get();
  if (!doc.exists) return [];

  const data = doc.data() as Record<string, unknown>;
  const ids = new Set<number>();
  const add = (v: unknown) => {
    const n = toNum(v);
    if (n != null && n > 0) ids.add(n);
  };

  if (Array.isArray(data.user_ids)) data.user_ids.forEach(add);
  if (Array.isArray(data.members_ids)) data.members_ids.forEach(add);
  if (Array.isArray(data.users))
    (data.users as Record<string, unknown>[]).forEach((u) => add(u?.id));
  if (Array.isArray(data.members))
    (data.members as Record<string, unknown>[]).forEach((m) =>
      add(m?.staff_id ?? m?.user_id ?? m?.id),
    );

  return [...ids];
}

/**
 * When the newest message in a collection arrived.
 *
 * It reads a single document, not the whole list. This is the cheapest possible
 * answer to "is there anything new?": `last_message.created_at` is already
 * indexed (the same index the list sorts on), so a `limit(1)` query is one read
 * even with a thousand documents in the collection.
 *
 * Without it every check re-read the whole list — 108 documents, changed or not.
 * Firestore charges for every read, so that was money spent for nothing.
 */
export async function latestActivityAt(
  collection: string,
): Promise<string | null> {
  const db = getDb();
  if (!db) return null;
  const snap = await db
    .collection(collection)
    .orderBy("last_message.created_at", "desc")
    .limit(1)
    .get();
  const doc = snap.docs[0];
  if (!doc) return null;
  const last = doc.data().last_message as Record<string, unknown> | undefined;
  return toIso(last?.created_at);
}

/** One chat that has gone unanswered, as the reminder job reads it. */
export interface WaitingChat {
  collection: string;
  doc_id: string;
  /** Everyone in it, by user id. */
  user_ids: number[];
  /** Who wrote the message that is waiting. */
  sender_id: number | null;
  message_count: number;
  /** How much of the thread each person has read. */
  unread_messages: Record<string, number>;
  /** How much of it they had already been reminded about. */
  reminded: Record<string, number>;
  /** When the last message was written, in ms; null when it carries no time. */
  last_message_at: number | null;
  /** The "pending messages" pushes each person has had about it — see `reminder-steps`. */
  push_reminded: Record<string, { at: number; step: number }>;
}

/**
 * Chats whose last message has been sitting unread for a while.
 *
 * Asked of one collection at a time, and only over a window — messages older
 * than `before` and newer than `after` — so the job reads the handful of chats
 * that have just gone quiet rather than every chat the school has ever had.
 * These are billed per document read, and this runs all day.
 */
export async function chatsAwaitingReminder(
  collection: string,
  after: Date,
  before: Date,
): Promise<WaitingChat[]> {
  const db = getDb();
  if (!db) return [];

  const snap = await db
    .collection(collection)
    .where("last_message.created_at", ">=", after)
    .where("last_message.created_at", "<=", before)
    .get();

  return snap.docs.map((doc) => {
    const data = doc.data() as Record<string, unknown>;
    const last = data.last_message as Record<string, unknown> | undefined;
    const sender = last?.user as Record<string, unknown> | undefined;
    return {
      collection,
      doc_id: doc.id,
      /*
       * Everybody in the chat, however this document happens to record them.
       *
       * This read only `users`, and `users` is written in exactly one place —
       * a staff-to-staff conversation. A child's group chat and a parent's own
       * thread are created by `appendChatMessage`, which writes the message,
       * the count and `unreadMessages` and nothing else, so they have no such
       * array: the reminder jobs saw nobody in them and quietly reminded no
       * parent at all, which is the one case they exist for. `chatRecipients`
       * has always unioned every shape for this reason; this does the same.
       */
      user_ids: participantIds(data),
      sender_id: sender ? toNum(sender.id) : null,
      message_count:
        typeof data.message_count === "number" ? data.message_count : 0,
      unread_messages:
        data.unreadMessages && typeof data.unreadMessages === "object"
          ? (data.unreadMessages as Record<string, number>)
          : {},
      reminded:
        data.remindedMessages && typeof data.remindedMessages === "object"
          ? (data.remindedMessages as Record<string, number>)
          : {},
      last_message_at: ((iso) => (iso ? Date.parse(iso) : null))(
        toIso(last?.created_at),
      ),
      push_reminded:
        data.pushReminders && typeof data.pushReminders === "object"
          ? (data.pushReminders as Record<string, { at: number; step: number }>)
          : {},
    };
  });
}

/**
 * Remembers which "pending messages" push this person has had about the
 * chat's last message, so the next run does not send it again.
 */
export async function markPushReminder(
  collection: string,
  docId: string,
  userId: number,
  mark: { at: number; step: number },
): Promise<void> {
  const db = getDb();
  if (!db || !docId) return;
  await db
    .collection(collection)
    .doc(docId)
    .update({ [`pushReminders.${userId}`]: mark });
}

/**
 * Remembers that this person has been told about the thread up to here.
 *
 * Without it the job would tell them again every time it ran, which is how a
 * reminder becomes the thing people turn off.
 */
export async function markChatReminded(
  collection: string,
  docId: string,
  userId: number,
  count: number,
): Promise<void> {
  const db = getDb();
  if (!db || !docId) return;
  await db
    .collection(collection)
    .doc(docId)
    .update({ [`remindedMessages.${userId}`]: count });
}
