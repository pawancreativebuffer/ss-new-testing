/**
 * Incidents feature DTOs — JSON-safe (no BigInt/Date). Mirrors the legacy `incidents` +
 * `incident_students` (CLAUDE.md §6, PHASE_5_PLAN §5b). `status`: 0 = Pending, 1 = Approved,
 * 2 = Rejected.
 */

/** Status enum values + labels (legacy badge text). */
export const INCIDENT_STATUS = {
  PENDING: 0,
  APPROVED: 1,
  REJECTED: 2,
} as const;

export const INCIDENT_STATUS_LABEL: Record<number, string> = {
  0: "Pending",
  1: "Approved",
  2: "Rejected",
};

export interface IncidentListItem {
  id: number;
  nature_of_injury: string;
  teacher_id: number;
  teacher_name: string | null;
  first_aid_administered: string | null;
  incident_date: string | null;
  /** Raw `HH:mm:ss` time string (formatted to `h:mm A` in the table). */
  incident_time: string | null;
  status: number;
  status_label: string;
}

export interface IncidentStudent {
  id: number;
  name: string | null;
}

export interface IncidentDetail {
  id: number;
  teacher_id: number;
  teacher_name: string | null;
  nature_of_injury: string;
  first_aid_administered: string | null;
  parent_notified: string | null;
  incident_date: string | null;
  incident_time: string | null;
  note: string | null;
  staff_only: boolean;
  incident_pic: string | null;
  incident_pic_url: string | null;
  sign_url: string | null;
  admin_sign_file: string | null;
  admin_sign_url: string | null;
  teacher_sign_file: string | null;
  teacher_sign_url: string | null;
  parent_sign_file: string | null;
  parent_sign_url: string | null;
  status: number;
  status_label: string;
  rejection_reason: string | null;
  students: IncidentStudent[];
  student_ids: number[];
  created_at: string | null;
  updated_at: string | null;
}
