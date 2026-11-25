/**
 * Zod schemas for the Incidents feature — shared by the web form, server actions, and the
 * `/api/incidents` route handlers. Ports the legacy `IncidentController` validation rules
 * verbatim (PHASE_5_PLAN §5b.4).
 */
import { z } from "zod";

import {
  flagSchema,
  isNotAfterSchoolToday,
  NOT_IN_FUTURE,
  paginationSchema,
} from "@/lib/validations";

const optionalText = z.string().trim().max(255).optional().nullable();
/* The note column is LONGTEXT (the old app widened it), and notes longer than
   255 are already on file — capped so one request cannot carry a book. */
const noteText = z.string().trim().max(5000).optional().nullable();

/** A list of student ids (legacy `student_id[]`). Accepts JSON-array or repeated form fields. */
const studentIdArray = z
  .array(z.coerce.number().int().positive())
  .min(1, "Choose at least one student.");

/**
 * Create payload (the JSON `payload` field of the multipart form). Files (`incident_pic`,
 * `teacher_sign_file`) travel as separate FormData parts and are validated in the action.
 */
export const incidentCreateSchema = z.object({
  // Only "Students Involved" is mandatory (web parity); all other fields are optional.
  student_id: studentIdArray,
  /** Required for admins; teachers may omit it (service falls back to their own teacher id). */
  teacher_id: z.coerce.number().int().positive().optional().nullable(),
  nature_of_injury: z.string().trim().max(255).optional().nullable(),
  first_aid_administered: optionalText,
  parent_notified: optionalText,
  incident_date: z
    .string()
    .trim()
    .optional()
    .nullable()
    .refine(isNotAfterSchoolToday, NOT_IN_FUTURE),
  incident_time: z.string().trim().optional().nullable(),
  note: noteText,
  staff_only: flagSchema.optional().default(false),
});
export type IncidentCreateInput = z.infer<typeof incidentCreateSchema>;

/**
 * Update payload. `id` required; `student_id` optional (synced only when present);
 * the `status==2 ⇒ rejection_reason required` rule is enforced in the service (422).
 */
export const incidentUpdateSchema = z.object({
  id: z.coerce.number().int().positive(),
  student_id: studentIdArray.optional(),
  teacher_id: z.coerce.number().int().positive().optional().nullable(),
  nature_of_injury: z.string().trim().min(1).optional(),
  first_aid_administered: optionalText,
  parent_notified: optionalText,
  incident_date: z
    .string()
    .trim()
    .optional()
    .nullable()
    .refine(isNotAfterSchoolToday, NOT_IN_FUTURE),
  incident_time: z.string().trim().optional().nullable(),
  note: noteText,
  staff_only: flagSchema.optional(),
  status: z.coerce.number().int().min(0).max(2).optional(),
  rejection_reason: optionalText,
});
export type IncidentUpdateInput = z.infer<typeof incidentUpdateSchema>;

/** Decline (reject) — `incident_id` + `rejection_reason` (max 255). */
export const incidentDeclineSchema = z.object({
  incident_id: z.coerce.number().int().positive(),
  rejection_reason: z.string().trim().min(1, "Reason is required").max(255),
});
export type IncidentDeclineInput = z.infer<typeof incidentDeclineSchema>;

/** Approve — `incident_id` (the `approval_signature` file is validated in the route/action). */
export const incidentApproveSchema = z.object({
  incident_id: z.coerce.number().int().positive(),
});
export type IncidentApproveInput = z.infer<typeof incidentApproveSchema>;

/** Teacher signature — `incident_id` (the `teacher_sign_file` is validated in the route/action). */
export const incidentTeacherSignSchema = z.object({
  incident_id: z.coerce.number().int().positive(),
});
export type IncidentTeacherSignInput = z.infer<
  typeof incidentTeacherSignSchema
>;

/**
 * List query (web table). Search hits `nature_of_injury`.
 *
 * The same four the app's filter sheet asks for — the student, where the report
 * stands, and the days it falls between.
 */
export const incidentListQuerySchema = paginationSchema.extend({
  student_id: z.coerce.number().int().positive().optional(),
  status: z.coerce.number().int().min(0).max(2).optional(),
  start_date: z.string().trim().optional(),
  end_date: z.string().trim().optional(),
});
export type IncidentListQuery = z.infer<typeof incidentListQuerySchema>;

/**
 * API list filters (legacy `start_date` / `end_date` / `student_id`), plus the
 * standing of the report.
 *
 * `status` is the office's own filter — 0 pending, 1 approved, 2 rejected. A
 * teacher or a parent is held to approved reports whatever they ask for; that
 * is decided in the service, not here.
 */
export const incidentApiListQuerySchema = paginationSchema.extend({
  start_date: z.string().trim().optional(),
  end_date: z.string().trim().optional(),
  student_id: z.coerce.number().int().positive().optional(),
  status: z.coerce.number().int().min(0).max(2).optional(),
});
export type IncidentApiListQuery = z.infer<typeof incidentApiListQuerySchema>;
