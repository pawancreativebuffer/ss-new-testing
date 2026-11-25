/**
 * Zod schemas for the Vacancies (jobs) + Candidates feature — shared by the portal forms,
 * server actions, the public application form, and the `/api/*-job*` route handlers. Mirrors
 * the legacy `VacancyController` validation (title/location/contract/description) and
 * `applyJob` (name/email/position required).
 */
import { z } from "zod";

import { emailSchema, paginationSchema } from "@/lib/validations";

/*
 * Two sizes, because the columns are two sizes.
 *
 * Everything here was allowed 2000 characters while most of these columns hold
 * 255 — and a value between the two was accepted by the form, refused by
 * MariaDB, and surfaced as a 500 with nothing pointing at the field. `title`
 * and `description` really are TEXT columns, so they keep the longer rule.
 */
const LINE_MAX = 255;
const line = z
  .string()
  .trim()
  .max(LINE_MAX, `Keep this to ${LINE_MAX} characters`)
  .optional()
  .nullable();
const text = z.string().trim().max(2000).optional().nullable();

export const vacancyFormSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(2000),
  location: line,
  contract: line,
  schedule_info: z
    .string()
    .trim()
    .min(1, "Schedule is required")
    .max(LINE_MAX, `Keep the schedule to ${LINE_MAX} characters`),
  pay_info: line,
  expected_hours_info: line,
  description: text,
});
export type VacancyFormInput = z.infer<typeof vacancyFormSchema>;

export const vacancyListQuerySchema = paginationSchema;
export type VacancyListQuery = z.infer<typeof vacancyListQuerySchema>;

export const candidateListQuerySchema = paginationSchema.extend({
  job_id: z.coerce.number().int().positive().optional(),
});
export type CandidateListQuery = z.infer<typeof candidateListQuerySchema>;

/** Public job application (legacy `applyJob`). Resume travels as a FormData file part. */
export const applyJobSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: emailSchema,
  phone: z.string().trim().max(50).optional().nullable(),
  position: z.string().trim().min(1, "Position is required"),
  job_id: z.coerce.number().int().positive().optional(),
  tell_us_about_experience: z.string().trim().max(5000).optional().nullable(),
  /** Pre-uploaded resume filename (mobile `/api/apply-job` two-step flow). */
  resume: z.string().trim().max(255).optional().nullable(),
});
export type ApplyJobInput = z.infer<typeof applyJobSchema>;
