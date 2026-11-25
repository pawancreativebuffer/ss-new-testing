/**
 * Medical & Seizures feature DTOs — JSON-safe (no Prisma `BigInt`/`Date`). Mirrors the
 * legacy `track_seizures`, `kid_medications`, `kid_medication_logs`, `kid_physicians`
 * (CLAUDE.md §6, Phase 5c).
 */

/** A single seizure log (legacy `track_seizures`), with eager kid + user names. */
export interface SeizureItem {
  id: number;
  kid_id: number | null;
  user_id: number | null;
  kid_name: string | null;
  user_name: string | null;
  start_time: string | null;
  end_time: string | null;
  date: string | null;
  type_of_seizures: string | null;
  antecedent: string | null;
  postical: string | null;
  medication_given: string | null;
  status: number;
}

/** A row on the seizure student-picker list (click → that kid's logs). */
export interface SeizureStudentRow {
  id: number;
  name: string | null;
  image: string | null;
  /** The child's own room — the app's roster row shows it under the name. */
  room_name: string | null;
  admission_number: string | null;
}

/** A medication on file for a student (legacy `kid_medications`). */
export interface MedicationItem {
  id: number;
  kid_id: number | null;
  name: string | null;
  dosage: string | null;
  type: string | null;
  route: string | null;
  time: string | null;
  administer: string | null;
  special_instructions: string | null;
  medication_given_by: number | null;
}

/** A prescribing physician on file for a student (legacy `kid_physicians`). */
export interface PhysicianItem {
  id: number;
  kid_id: number | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  type: string | null;
}

/**
 * A row on the student Medication Log page (legacy `kid_medication_logs`). Re-declared
 * here (distinct from the Students-module DTO) so the medical feature is self-contained;
 * the Students module's `getMedicationLogs` returns its own equivalent shape.
 */
export interface MedicationLogItem {
  id: number;
  kid_id: number | null;
  date: string | null;
  medication_name: string | null;
  medication_time: string | null;
  dosage: string | null;
  administer: string | null;
  status: number;
  teacher_name: string | null;
}

/** Result of `assignMedicineAdmin` (legacy API `data` payload). */
export interface MedicineAdminResult {
  kid_id: number | null;
  medication_id: number;
  medication_given_by: number | null;
  teacher_name: string;
}
