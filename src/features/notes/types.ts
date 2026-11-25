/**
 * Notes feature DTOs — JSON-safe. Mirror the legacy `notes` + `note_likes` (CLAUDE.md §6,
 * MIGRATION_PLAN Phase 6). A note is sent by a staff/admin user (`note_created_user_id`)
 * about a student, addressed to the student's linked user account
 * (`note_attendee_user_id = kids.user_id`); the display name is the kid's `guardian_name`.
 *
 * `status`: null = Pending (teacher-created, awaiting school-admin approval), 1 = Approved,
 * 2 = Rejected. School-admin-created notes are auto-approved (status 1).
 */

export const NOTE_STATUS = {
  APPROVED: 1,
  REJECTED: 2,
} as const;

export const NOTE_STATUS_LABEL: Record<number, string> = {
  1: "Approved",
  2: "Rejected",
};

/** Pending is stored as NULL — label it consistently. */
export function noteStatusLabel(status: number | null): string {
  if (status === null) return "Pending";
  return NOTE_STATUS_LABEL[status] ?? "Pending";
}

export interface NoteListItem {
  id: number;
  title: string | null;
  description: string | null;
  /** Kid's `guardian_name` (legacy `note_attendee_user_name`). */
  student_name: string | null;
  /** The student's linked user id (`note_attendee_user_id`). */
  student_user_id: number | null;
  student_image_url: string | null;
  created_by_name: string | null;
  created_by_image_url: string | null;
  file_url: string | null;
  note_date: string | null;
  note_time: string | null; // "h:mm A"
  status: number | null;
  status_label: string;
  reject_reason: string | null;
  like_count: number;
  is_liked: boolean;
}

export interface NoteDetail extends NoteListItem {
  created_at: string | null;
  updated_at: string | null;
}

export interface StudentOption {
  /** `note_attendee_user_id` = kids.user_id. */
  value: string;
  label: string;
}
