/**
 * Zod schemas for the Medical & Seizures feature (Phase 5c) — shared by the web forms,
 * server actions, and the `/api/track-seizure` + `/api/students/*` medical route handlers.
 * Field names and required rules mirror the legacy `TrackSeizureController` /
 * `KidsController` / `StudentControlller` validators verbatim.
 */
import { z } from "zod";

import {
  isNotAfterSchoolToday,
  NOT_IN_FUTURE,
  paginationSchema,
} from "@/lib/validations";

const required = (label: string) =>
  z.string().trim().min(1, `${label} is required`);

/**
 * A line of text the column can actually hold.
 *
 * `type_of_seizures`, `antecedent`, `postical` and `medication_given` are
 * VarChar(255) in `track_seizures`, and nothing capped them — so a long note
 * typed into "what happened afterwards" came back as a database error on save
 * instead of as a field asking to be shortened. The student wizard caps the
 * same kind of field at 255 for the same reason.
 */
const requiredLine = (label: string, max = 255) =>
  required(label).max(max, `${label} must be ${max} characters or fewer`);

/**
 * Track Seizure create/update. The legacy validator requires all of these; the web
 * `storeWeb` derives `user_id` from the auth user (so it's optional here and the API
 * route enforces it explicitly).
 */
export const seizureSchema = z.object({
  kid_id: z.coerce.number().int().positive("Student is required"),
  user_id: z.coerce.number().int().positive().optional(),
  start_time: required("Start time"),
  end_time: required("End time"),
  date: required("Date").refine(isNotAfterSchoolToday, NOT_IN_FUTURE),
  type_of_seizures: requiredLine("Type of seizure"),
  antecedent: requiredLine("Antecedent"),
  postical: requiredLine("Postictal"), // legacy column spelling: `postical`
  medication_given: requiredLine("Medication given"),
});
export type SeizureInput = z.infer<typeof seizureSchema>;

/** API list query for `/api/track-seizure/list` and per-student logs. */
export const seizureListQuerySchema = paginationSchema.extend({
  /** Legacy `limit` (0 ⇒ return all). */
  limit: z.coerce.number().int().min(0).optional(),
});
export type SeizureListQuery = z.infer<typeof seizureListQuerySchema>;

/** Seizure student-picker list query (web list page). */
export const seizureStudentsQuerySchema = paginationSchema;
export type SeizureStudentsQuery = z.infer<typeof seizureStudentsQuerySchema>;

/** assignMedicineAdmin — legacy `student_id`, `kid_medication_id`, `medicine_given_by`. */
export const medicineAdminSchema = z.object({
  student_id: z.coerce.number().int().positive(),
  kid_medication_id: z.coerce.number().int().positive(),
  medicine_given_by: z.coerce.number().int().positive(),
});
export type MedicineAdminInput = z.infer<typeof medicineAdminSchema>;

/** A single physician on file for a kid (legacy `kid_physicians`). */
export const physicianSchema = z.object({
  name: z.string().trim().min(1, "Physician name is required"),
  type: z.string().trim().max(255).optional().nullable(),
  email: z.string().trim().max(255).optional().nullable(),
  phone: z.string().trim().max(255).optional().nullable(),
});
export type PhysicianInput = z.infer<typeof physicianSchema>;

/** A single medication on file for a kid (legacy `kid_medications`). */
export const medicationSchema = z.object({
  name: z.string().trim().min(1, "Medication name is required"),
  dosage: z.string().trim().max(255).optional().nullable(),
  type: z.string().trim().max(255).optional().nullable(),
  route: z.string().trim().max(255).optional().nullable(),
  time: z.string().trim().max(255).optional().nullable(),
  administer: z.string().trim().max(255).optional().nullable(),
  special_instructions: z.string().trim().optional().nullable(),
});
export type MedicationInput = z.infer<typeof medicationSchema>;

/** Mark-given for a medication log (legacy `marklog`: status, id). */
export const markLogSchema = z.object({
  id: z.coerce.number().int().positive(),
  status: z.coerce.number().int().optional(),
});
export type MarkLogInput = z.infer<typeof markLogSchema>;
