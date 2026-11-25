/**
 * Zod schemas for the Assessments feature (Skill/Type → Task/Goal → KidsAssessment → Trial).
 * Shared by web forms, server actions, and the `/api/{skill,task,assessments}` route handlers.
 * Mirrors the legacy Skill/Task/AssessmentController request shapes (PHASE_5_PLAN §5a).
 */
import { z } from "zod";

import { ASSESSMENT_CODES } from "@/config/constants";
import { paginationSchema } from "@/lib/validations";

/* --------------------------------- Skills / Types --------------------------------- */

export const skillFormSchema = z.object({
  skill_name: z.string().trim().min(1, "Type name is required").max(255),
});
export type SkillFormInput = z.infer<typeof skillFormSchema>;

export const skillListQuerySchema = paginationSchema;
export type SkillListQuery = z.infer<typeof skillListQuerySchema>;

/* ---------------------------------- Tasks / Goals --------------------------------- */

/** Kid ids may arrive as `["all"]` (legacy) or a list of numeric ids. */
const kidSelection = z
  .array(z.union([z.literal("all"), z.coerce.number().int().positive()]))
  .default([]);

export const taskFormSchema = z.object({
  task_name: z.string().trim().min(1, "Goal name is required").max(255),
  skill_id: z.coerce
    .number()
    .int()
    .positive("Choose the type it belongs under."),
  kids: kidSelection,
});
export type TaskFormInput = z.infer<typeof taskFormSchema>;

export const taskListQuerySchema = paginationSchema.extend({
  /** Filter by skill/type id; "All" (or omitted) = no filter. */
  skill_id: z
    .preprocess(
      (v) => (v === "" || v === "All" || v === null ? undefined : v),
      z.coerce.number().int().positive(),
    )
    .optional(),
  /** "pending" = goals with no assigned kids (legacy `has('kids',0)`). */
  status: z.enum(["all", "pending"]).default("all"),
});
export type TaskListQuery = z.infer<typeof taskListQuerySchema>;

/* ------------------------------------ Assessments --------------------------------- */

/** Period value like "2023-1" (or undefined → current period). */
const periodValue = z
  .string()
  .regex(/^\d{4}-[12]$/)
  .optional();

/** Period value for the list filter — a half-year, or "all" (no period restriction). */
const periodOrAllValue = z
  .string()
  .regex(/^(\d{4}-[12]|all)$/)
  .optional();

export const assessmentStudentsQuerySchema = paginationSchema.extend({
  period: periodOrAllValue,
  /** Optional teacher filter (legacy `teacher`/`user_id`). */
  teacher: z.coerce.number().int().positive().optional(),
});
export type AssessmentStudentsQuery = z.infer<
  typeof assessmentStudentsQuerySchema
>;

export const studentAssessmentQuerySchema = paginationSchema.extend({
  period: periodValue,
});
export type StudentAssessmentQuery = z.infer<
  typeof studentAssessmentQuerySchema
>;

/** One assessment block in the `saveAssessments` payload (one Task × Kid). */
export const saveAssessmentItemSchema = z.object({
  kid_id: z.coerce.number().int().positive(),
  task_id: z.coerce.number().int().positive(),
  /** Existing KidsAssessment id, when editing. */
  kidAssessment_id: z.coerce.number().int().positive().optional().nullable(),
  /** Trial ids aligned to the codes below (for updates); blanks → create. */
  kidAssessment_trail_id: z
    .array(z.coerce.number().int().positive().nullable())
    .default([]),
  /** Up to 3 trial codes (legacy `sub-ass`). */
  codes: z.array(z.enum(ASSESSMENT_CODES)).default([]),
  /** Per-trial remarks aligned to `codes`. */
  remarks: z.array(z.string().nullable()).default([]),
});

export const saveAssessmentsSchema = z.object({
  assessments: z.array(saveAssessmentItemSchema).min(1),
});
export type SaveAssessmentsInput = z.infer<typeof saveAssessmentsSchema>;
export type SaveAssessmentItem = z.infer<typeof saveAssessmentItemSchema>;

export const updateSummarySchema = z.object({
  id: z.coerce.number().int().positive(),
  summary: z.string().trim().min(1, "Summary is required"),
});
export type UpdateSummaryInput = z.infer<typeof updateSummarySchema>;

export const trialsQuerySchema = z.object({
  kidid: z.coerce.number().int().positive(),
  kidAssessmentId: z.coerce.number().int().positive(),
});
export type TrialsQuery = z.infer<typeof trialsQuerySchema>;

/** Body for the bulk-trials lookup (legacy `getMultipleKidsAssesmentsTrials`). */
export const multipleTrialsSchema = z.object({
  taskId: z.coerce.number().int().positive(),
  kidids: z.array(z.coerce.number().int().positive()).min(1),
});
export type MultipleTrialsInput = z.infer<typeof multipleTrialsSchema>;
