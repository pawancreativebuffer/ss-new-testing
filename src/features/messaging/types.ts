/**
 * Messaging feature DTOs — JSON-safe. Direct 1:1 messages (CLAUDE.md §6, Phase 7a). Group and
 * staff-group chats (whose bodies live in Firestore) are Phase 7b/7c + Phase 9.
 */

/** A person the current user can message, with last-message preview + unseen count. */
export interface ContactItem {
  user_id: number;
  name: string | null;
  role: number | null;
  role_name: string;
  image_url: string | null;
  last_message: string | null;
  last_message_at: string | null;
  /** Display name of whoever sent the last message (legacy red "Name (Role)" line). */
  last_sender_name: string | null;
  /** Short role label for the last sender — "Admin" · "Staff" · "Parent". */
  last_sender_label: string | null;
  /** Unseen messages from this contact to the current user. */
  unseen_count: number;
  /** Firestore chat document id (staff/admin 1:1 chat); null until a chat exists. */
  chat_doc_id: string | null;
  /** Contact-list seen status — unread / seen / delivered / none. */
  status: "unread" | "seen" | "delivered" | "none";
}

/** One message in a thread. */
export interface MessageItem {
  /** Firestore message doc id — a string so it never mixes with legacy numeric ids. */
  id: string;
  sender_id: number | null;
  receiver_id: number | null;
  message: string | null;
  file_url: string | null;
  status: number;
  created_at: string | null;
  /** True when the current user sent it. */
  is_mine: boolean;
  sender_name: string | null;
  sender_image_url: string | null;
}

/** The other party's header info for an open thread. */
export interface ThreadHeader {
  user_id: number;
  name: string | null;
  role: number | null;
  role_name: string;
  image_url: string | null;
}

export interface Thread {
  contact: ThreadHeader;
  messages: MessageItem[];
}
