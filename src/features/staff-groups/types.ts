/**
 * Staff Groups feature DTOs — JSON-safe (CLAUDE.md §6, Phase 7c). A staff group is an internal
 * admin/teacher chat; its `conversation_id` maps to the Firestore staff-group chat. Members are
 * admins (role "5", keyed by `users.id`) auto-added on create, plus teachers (role "2", keyed by
 * `teachers.id`).
 */
export interface StaffGroupMemberItem {
  staff_id: number;
  role: string | null;
  name: string | null;
  is_admin: boolean;
}

export interface StaffGroupItem {
  id: number;
  name: string;
  conversation_id: string | null;
  members: StaffGroupMemberItem[];
  /** Latest Firestore message (contact-list preview) — null when none / Firestore off. */
  last_message: string | null;
  last_sender_name: string | null;
  last_sender_label: string | null;
  last_activity: string | null;
  status: "unread" | "seen" | "delivered" | "none";
  /** How many messages this user has not read — the badge count. */
  unread_count: number;
}
