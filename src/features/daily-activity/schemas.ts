/**
 * Zod schema for the Daily Activity lists (legacy `DailyActivityController` index /
 * mediaPendingApproval / pendingNotesApproval). Shared filters drive all three tables:
 * an optional `student_id` (kids.user_id), a `session` (Daily / Weekly, default Weekly),
 * and a `date` (the day, or the anchor day of the week).
 */
import { z } from "zod";

import { paginationSchema } from "@/lib/validations";

export const dailyActivityQuerySchema = paginationSchema.extend({
  /** kids.user_id of the selected student (the "Search Student" dropdown); omit for all. */
  student_id: z.coerce.number().int().positive().optional(),
  session: z.enum(["Daily", "Weekly"]).default("Weekly"),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-06-30.")
    .optional(),
});
export type DailyActivityQuery = z.infer<typeof dailyActivityQuerySchema>;
