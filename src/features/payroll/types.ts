/**
 * Payroll feature DTOs — JSON-safe. Mirror the legacy `PayrollController` DataTable output
 * (CLAUDE.md §4): one row per teacher-day with punctuality status and computed pay.
 */
import type { StatusKind } from "@/lib/salary-calc";

export interface PayrollItem {
  /** Synthetic key (legacy keyed by teacher_id + date). */
  key: string;
  teacher_id: number;
  teacher_name: string | null;
  /** Legacy "MMM d, yyyy". */
  date: string | null;
  date_raw: string; // yyyy-MM-dd (for detail/delete links)
  shift: string | null;
  checkin: string | null; // "h:mm A"
  checkout: string | null;
  instatus: StatusKind;
  instatus_detail: string;
  outstatus: StatusKind;
  outstatus_detail: string;
  timestatus: "Completed" | "Not Completed";
  totalhours: string; // "{h}h {m}m"
  /** Regular (non-overtime) minutes — feeds the "Total = X hrs Y mins" footer. */
  regular_minutes: number;
  overtime: string;
  /** The same overtime as a number, for adding a range up. */
  overtime_minutes: number;
  today_salary: number;
  overtime_salary: number;
  remarks?: string | null;
}

/** Payroll detail row — individual punches for a teacher-day (legacy `show`). */
export interface PayrollDetailRow {
  id: number;
  teacher_id: number;
  date: string | null;
  date_raw: string;
  name: string | null;
  checkin: string | null;
  checkout: string | null;
  in_sign_url: string | null;
  out_sign_url: string | null;
  totalhours: string;
  leave_type: string | null;
  today_salary: number;
  remarks: string | null;
}

export interface TeacherOption {
  id: number;
  name: string | null;
}

/**
 * One person's whole range — what a week or a month of payroll is read as.
 *
 * The days are still there behind it: this is the total, and the calendar in
 * front of it is how a particular day is reached.
 */
export interface PayrollStaffSummary {
  teacher_id: number;
  teacher_name: string | null;
  /** Days with at least one punch in the range. */
  days_worked: number;
  total_minutes: number;
  overtime_minutes: number;
  total_pay: number;
}
