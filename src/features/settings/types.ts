/**
 * Settings / Profile DTOs — JSON-safe (no Prisma `BigInt`/`Date`). The profile combines the
 * logged-in `users` row with the linked `teachers` row (teachers edit extra fields).
 */
export interface ProfileDetail {
  user_id: number;
  role: number;
  role_label: string;
  /** True when the user owns a `teachers` row (extended profile + approval-gated email/phone). */
  is_teacher: boolean;
  teacher_id: number | null;
  staff_id: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  image: string | null;
  image_url: string | null;
  // Teacher-only fields
  gender: string | null;
  dob: string | null;
  joining_date: string | null;
  /** Weekdays worked, "1,3,5"; null is every weekday. Set by the office. */
  work_days: string | null;
  experience: string | null;
  qualification: string | null;
  disease: number | null;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  zipcode: string | null;
  /** What the school calls the job — "Lead Teacher". */
  designation: string | null;
  department: string | null;
  /**
   * The rooms this member of staff is assigned to.
   *
   * A teacher's own screen is the one place their rooms matter to them, and
   * `/api/staff/show/{id}` — which carries them for the office — refuses a
   * teacher outright.
   */
  rooms: { id: number; name: string | null }[];
}

/** A row in the admin "Profile Update Requests" queue. */
export interface ProfileRequestRow {
  id: number;
  user_id: number;
  user_name: string | null;
  role_label: string;
  field: string;
  old_value: string | null;
  new_value: string | null;
  status: number;
  status_label: string;
  created_at: string | null;
}
