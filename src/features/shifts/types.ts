/**
 * Shifts feature DTOs — JSON-safe. Mirrors the legacy `shifts` +
 * `teacher_shift_assignments` (CLAUDE.md §4, §6). "Active" shifts are `is_active = true`
 * and not soft-deleted; "Inactive" shifts are deactivated (`is_active = false`).
 */

/** A teacher currently assigned to a shift (latest `teacher_shift_assignment`). */
export interface ShiftTeacher {
  id: number;
  name: string | null;
  image_url: string | null;
}

export interface ShiftListItem {
  id: number;
  name: string | null;
  /** Legacy `h:mm A` display, e.g. "8:00 AM". */
  start_time: string | null;
  end_time: string | null;
  shift_hours: number | null;
  is_active: boolean;
}

export interface ShiftDetail {
  id: number;
  name: string | null;
  start_time: string | null;
  end_time: string | null;
  shift_hours: number | null;
  is_active: boolean;
  is_deleted: boolean;
  /** Legacy "MMM d, yyyy" created-on label. */
  created_on: string | null;
  teachers: ShiftTeacher[];
}
