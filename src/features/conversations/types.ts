/**
 * Group Conversations feature DTOs — JSON-safe (CLAUDE.md §6, Phase 7b). Per-kid School (1) /
 * Office (2) group chats. Members: School Admins, parents, and (School only) the kid's room
 * teachers. `group_uuid` → Firestore group chat; a parent's private chat → `conversation_id`.
 */
export type ChatType = "school" | "office";

export interface GroupPerson {
  id: number;
  name: string | null;
  image_url: string | null;
}

export interface GroupParent extends GroupPerson {
  /** True when this parent has switched to a private (1:1) conversation. */
  is_private: boolean;
}

export interface PrivateConversation {
  conversation_id: string | null;
  parent_id: number | null;
  parent_name: string | null;
}

export interface GroupDetail {
  group_id: number;
  group_uuid: string | null;
  chat_type: ChatType;
  group_type: number;
  student: GroupPerson;
  admins: GroupPerson[];
  parents: GroupParent[];
  teachers: GroupPerson[];
  conversations: PrivateConversation[];
}

export interface StudentListItem {
  kid_id: number;
  name: string | null;
  image_url: string | null;
}

/**
 * One row of the legacy "Parent Messaging" contact list — a student's School/Office group with
 * its Firestore-sourced last message, sender and activity time, plus a seen/unread status.
 */
export interface ConversationContactRow {
  kid_id: number;
  group_uuid: string | null;
  student_name: string | null;
  student_image_url: string | null;
  last_message: string | null;
  last_sender_name: string | null;
  /** Display role of the last sender — "Admin" or "Parent" (legacy red label). */
  last_sender_role: string | null;
  last_activity: string | null;
  /** unread (red dot) · seen (green ticks) · delivered (grey ticks) · none (no messages). */
  status: ChatStatus;
  /**
   * How many messages this user has not read yet.
   *
   * `status` only says that something is unread, not how much. The badge needs
   * the number, and since the chat metadata has already been read, this comes
   * for free.
   */
  unread_count: number;
}

export type ChatStatus = "unread" | "seen" | "delivered" | "none";
