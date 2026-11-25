/**
 * Student (Kid) feature types — plain, JSON-serializable DTOs returned by the service
 * (no Prisma `BigInt`/`Date`). Mirrors the legacy `kids` + `kid_second_parents` shape
 * (CLAUDE.md §6).
 */

/** A guardian/parent linked to a student (legacy `kid_second_parents`). */
export interface StudentGuardian {
  id: number;
  name: string | null;
  relationship: string | null;
  /** Raw digits (formatted for display via `formatPhone`). */
  phone_number: string | null;
  email: string | null;
  address: string | null;
  is_primary: boolean;
  parent_priority: number | null;
}

/** Row shape for the students list table. */
export interface StudentListItem {
  id: number;
  name: string | null;
  admission_number: string | null;
  gender: string | null;
  status: number;
  disease: string | null;
  joining_date: string | null;
  guardian_name: string | null;
  guardian_phone_number: string | null;
  image: string | null;
  form_status: string;
  room_name: string | null;
  /** The part-time room they also attend, if any — a therapy or a club. */
  part_time_room_name: string | null;
  /** Role label of the user who added the record (legacy "Added by" column). */
  added_by_label: string | null;
  /** Today's check-in/out times (legacy "Check In / Out" column; only set when the
   * attendance_status filter is active). */
  attendance_intime: string | null;
  attendance_outtime: string | null;
  created_at: string | null;
}

/** A row on the student Medication Log page (legacy `kid_medication_logs`). */
/**
 * A day's dose, as the app's endpoint answers it.
 *
 * Re-exported rather than described twice: the page and `/api/students/
 * medication-log/{kidId}` read the same rows through the same service, and two
 * shapes for one row is how `done_by` and `teacher_name` came to mean the same
 * thing.
 */
export type { MedicationLogItem } from "@/features/medical/types";

/** A medication on file for a student (legacy `kid_medications`). */
export interface StudentMedication {
  id: number;
  name: string | null;
  dosage: string | null;
  type: string | null;
  route: string | null;
  time: string | null;
  administer: string | null;
  /** `teachers.id` of the assigned medication admin, if any. */
  medication_given_by: number | null;
  /** Display name of the assigned medication admin (legacy "Medicine Given By"). */
  medication_given_by_name: string | null;
}

/** A prescribing physician on file for a student (legacy `kid_physicians`). */
export interface StudentPhysician {
  id: number;
  name: string | null;
  email: string | null;
  phone: string | null;
  type: string | null;
}

/** Full student record for the detail/edit views. */
export interface StudentDetail {
  id: number;
  name: string | null;
  admission_number: string | null;
  dob: string | null;
  gender: string | null;
  place_of_birth: string | null;
  address: string | null;
  street: string | null;
  city: string | null;
  country: string | null;
  state: string | null;
  postcode: string | null;
  status: number;
  disease: string | null;
  joining_date: string | null;
  /** ISO weekdays they attend ("1,2,3,4"); `null` is every weekday. */
  attend_days: string | null;
  grade: string | null;
  education_mode: string | null;
  guardian_name: string | null;
  guardian_relationship: string | null;
  guardian_phone_number: string | null;
  guardian_address: string | null;
  guardian_email: string | null;
  em_parent_name: string | null;
  em_relationship: string | null;
  em_phone_number: string | null;
  em_email: string | null;
  authorized_pickup: string | null;
  allergies: string | null;
  food_cond: string | null;
  food_cond_desc: string | null;
  medication: string | null;
  ditary_rest: string | null;
  kid_dis: string | null;
  kid_dis_desc: string | null;
  disability: string | null;
  disability_desc: string | null;
  behaviour: string | null;
  behaviour_desc: string | null;
  accomodation: string | null;
  accomodation_desc: string | null;
  summary: string | null;
  form_status: string;
  image: string | null;
  image_url: string | null;
  assigned_teacher: number | null;
  teacher_name: string | null;
  /** Name of the user who created the record (Overview "Added By"). */
  added_by_name: string | null;
  room_id: number | null;
  room_name: string | null;
  /**
   * The part-time room, kept apart from the one above.
   *
   * A child is in one full-time room and may also join one part-time room; the
   * two are separate assignments and replacing one must never touch the other.
   */
  part_time_room_id: number | null;
  part_time_room_name: string | null;
  guardians: StudentGuardian[];
  /** Active medications — seeds the edit form. */
  medications: StudentMedication[];
  /** All medications incl. soft-deleted — the read-only Medication tab (legacy parity). */
  medicationsAll: StudentMedication[];
  physicians: StudentPhysician[];
  created_at: string | null;
  updated_at: string | null;
}
