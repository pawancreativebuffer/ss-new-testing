/**
 * Attendance feature DTOs — JSON-safe. Mirror the legacy `attendances` table rows and the
 * DataTable column outputs of `AttendancesController` (CLAUDE.md §4).
 */

/** Student-attendance list row (legacy `index` DataTable). */
export interface StudentAttendanceItem {
  kid_id: number;
  name: string | null;
  image_url: string | null;
  /** The child's full-time room — shown to the office, which sees every room. */
  room: string | null;
  attendance_id: number | null;
  date: string | null; // attendance date ("yyyy-MM-dd") when a record exists
  droped_by_name: string | null;
  picked_by_name: string | null;
  in_sign_url: string | null;
  intime: string | null; // "h:mm A"
  out_sign_url: string | null;
  outtime: string | null; // "h:mm A"
  status: number | null;
  /** Marked absent by a member of staff — never inferred from an empty day. */
  absent: boolean;
  /** Due in on this date by the student's weekly days. */
  scheduled: boolean;
}

/** Monthly summary row (legacy `monthlyindex` DataTable). */
export interface MonthlyAttendanceItem {
  kid_id: number;
  name: string | null;
  room: string | null;
  days_attended: number;
  absent_days: number;
  hours_attended: string; // "0 Hr" or "X Hrs Y Mins"
  /** No-sign-out count, or "N/A" when the student has no attendance in the range (legacy). */
  no_sign_out: string;
}

/** Present list row — students marked present (status 1) on a date. */
export interface PresentAttendanceItem {
  attendance_id: number;
  kid_id: number;
  name: string | null;
  image_url: string | null;
  room: string | null;
  intime: string | null; // "h:mm A"
  outtime: string | null; // "h:mm A"
  droped_by_name: string | null;
  picked_by_name: string | null;
  status: number | null;
}

/** Absent list row (legacy `absentindex` DataTable). */
export interface AbsentAttendanceItem {
  /** The absence's attendance row — every row on the list is one staff marked. */
  attendance_id: number | null;
  kid_id: number;
  name: string | null;
  room: string | null;
  absent_date: string | null;
  absent_time: string | null; // "h:mm A"
  absent_note: string | null;
}

/** Teacher-attendance list row (legacy `teacherAttendanceList` DataTable). */
export interface TeacherAttendanceItem {
  attendance_id: number;
  teacher_id: number | null;
  name: string | null;
  in_sign_url: string | null;
  intime: string | null;
  out_sign_url: string | null;
  outtime: string | null;
  date: string | null; // "MMM d, yyyy"
}

/** Staff check-in result (an `attendance_logs` row + success/failure envelope). */
export interface StaffCheckInResult {
  ok: boolean;
  status: "success" | "failed";
  message: string;
  failure_reason: string | null;
  distance: number | null;
  /**
   * Which end of the day this was — `null` when nothing was recorded.
   *
   * One press does both: the first of the day starts it, the next one ends it.
   * Saying only "Attendance marked" left somebody checking out told the same
   * words as somebody checking in, with no way to know which had happened.
   */
  action?: "in" | "out" | null;
}
