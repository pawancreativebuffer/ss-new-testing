/**
 * Teacher / Staff feature DTOs — JSON-safe (no Prisma `BigInt`/`Date`). The login email
 * and phone come from the linked `users` row; the rest from `teachers` (CLAUDE.md §6).
 */
import type { SelectOption } from "@/types";

/** Room, shift and role picker options for the staff create/edit form. */
export interface StaffFormOptions {
  rooms: SelectOption[];
  shifts: SelectOption[];
  /** Roles written on the Roles page; built-in Staff is the form's default. */
  roles: SelectOption[];
}

export interface TeacherListItem {
  id: number;
  name: string | null;
  teacher_id: string | null;
  department: string | null;
  designation: string | null;
  gender: string | null;
  disease: number | null;
  phone: string | null;
  email: string | null;
  status: number;
  joining_date: string | null;
  image: string | null;
  /**
   * The shift they are on, by name.
   *
   * The column existed and said "N/A" for everybody — a fixed string, not an
   * answer — so a school that had assigned every shift saw none of them.
   */
  shift_name: string | null;
}

export interface TeacherDetail {
  id: number;
  user_id: number | null;
  name: string | null;
  teacher_id: string | null;
  email: string | null;
  phone: string | null;
  gender: string | null;
  dob: string | null;
  disease: number | null;
  qualification: string | null;
  department: string | null;
  designation: string | null;
  experience: string | null;
  assign_class: string | null;
  joining_date: string | null;
  /** Weekdays worked, "1,3,5"; null is every weekday. */
  work_days: string | null;
  salary: number | null;
  salary_type: string | null;
  status: number;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  zipcode: string | null;
  image: string | null;
  image_url: string | null;
  rooms: string[];
  /** Currently-assigned role-2 room ids (edit prefill). */
  assigned_room_ids: number[];
  /** Latest shift assignment (edit prefill). */
  assigned_shift_id: number | null;
  /** The written role they work under; null is built-in Staff. */
  access_role_id: number | null;
  access_role_name: string | null;
  /** The shift's name and hours — an id alone tells a reader nothing. */
  shift_name: string | null;
  shift_start_time: string | null;
  shift_end_time: string | null;
  /** Contracted hours (legacy `total_hours`) — what payroll is worked out from. */
  total_hours: number | null;
  shift_effective_from: string | null;
  created_at: string | null;
  updated_at: string | null;
}
