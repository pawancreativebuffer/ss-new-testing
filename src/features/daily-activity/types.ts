/**
 * Daily Activity feature DTOs — JSON-safe. Each of the three lists (Activity Summary,
 * Pending Media, Pending Notes) is a **per-student** row (legacy `DailyActivityController`,
 * CLAUDE.md §6): Sr No. · Student Name · Room Name · Activity · Action.
 */

/** Filter session — Daily (a single day) or Weekly (that day's Mon–Sun week). */
export type ActivitySession = "Daily" | "Weekly";

export interface DailyActivityRow {
  /** kids.id — used as the row key and for room / bulk-approve lookups. */
  id: number;
  /** kids.user_id — the student's linked user account (post `user_id` / note attendee). */
  student_user_id: number;
  name: string | null;
  room_name: string;
  /** Approved-or-pending post count in the window (Activity column). */
  media_count: number;
  /** Approved-or-pending note count in the window (Activity column). */
  notes_count: number;
}
