/**
 * Zod schemas for the Notes feature — shared by the web form/actions and the `/api/note`
 * route handlers. Ports the legacy `NoteController` validation (CLAUDE.md §6): only
 * `note_attendee_user_id` is required on create/update; title is derived from the first
 * sentence of the description; change-status requires a reason when rejecting.
 */
import { z } from "zod";

import { paginationSchema } from "@/lib/validations";

const optionalText = z.string().trim().optional().nullable();
const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-06-30.")
  .optional()
  .nullable();

/** Create payload (JSON `payload` of the multipart form; the optional `file` is separate). */
export const noteCreateSchema = z.object({
  note_attendee_user_id: z.coerce.number().int().positive({
    message: "Choose a student.",
  }),
  description: optionalText,
  note_date: dateString,
  note_time: optionalText,
});
export type NoteCreateInput = z.infer<typeof noteCreateSchema>;

/** Update payload — `id` + attendee required; other fields fall back to existing values. */
export const noteUpdateSchema = noteCreateSchema.extend({
  id: z.coerce.number().int().positive(),
  title: optionalText,
});
export type NoteUpdateInput = z.infer<typeof noteUpdateSchema>;

/**
 * Approve / reject (legacy `changeStatus`): status 1 = approve, 2 = reject. A reject requires
 * `reject_reason` (enforced via superRefine, mirroring the legacy 422).
 */
export const noteChangeStatusSchema = z
  .object({
    id: z.coerce.number().int().positive(),
    status: z.coerce
      .number()
      .int()
      .refine((v) => v === 1 || v === 2, {
        message: "Choose approve or reject.",
      }),
    reject_reason: optionalText,
  })
  .superRefine((val, ctx) => {
    if (val.status === 2 && !val.reject_reason?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reject_reason"],
        message: "A reason is required to reject a note.",
      });
    }
  });
export type NoteChangeStatusInput = z.infer<typeof noteChangeStatusSchema>;

/** Like toggle (legacy `note/like/{id}/{status}`): 1 = like, 0 = unlike. */
export const noteLikeSchema = z.object({
  id: z.coerce.number().int().positive(),
  status: z.coerce.number().int().min(0).max(1),
});
export type NoteLikeInput = z.infer<typeof noteLikeSchema>;

/** List query (web table + API). Optional student filter (`note_attendee_user_id`). */
export const noteListQuerySchema = paginationSchema.extend({
  student_id: z.coerce.number().int().positive().optional(),
  /** Written between these days, inclusive (`YYYY-MM-DD`, on `note_date`). */
  start_date: z.string().trim().optional(),
  end_date: z.string().trim().optional(),
  /** Written by this member of staff — a `teachers.id`, as every picker uses. */
  teacher_id: z.coerce.number().int().positive().optional(),
  /**
   * Who wrote it, for someone with no staff list to pick from.
   *
   * A teacher's notes were written either by them or by the office — the whole
   * school's staff picker is meaningless there — so they ask in those terms.
   * `me` is the caller's own account; `office` is Admin / School-Admin.
   */
  written_by: z.enum(["me", "office"]).optional(),
  /**
   * Where the note stands: `0` pending, `1` approved, `2` rejected.
   *
   * Pending is `status IS NULL` in the table — the column only ever holds a
   * decision — so `0` is this API's word for "not decided yet", the same way
   * the row badges read.
   */
  status: z.coerce.number().int().min(0).max(2).optional(),
});
export type NoteListQuery = z.infer<typeof noteListQuerySchema>;
