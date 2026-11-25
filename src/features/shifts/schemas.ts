/**
 * Zod schemas for the Shifts feature — shared by the web form, server actions, and the
 * `/api/shifts` route handlers. Reproduces the legacy `ShiftController` validation
 * (CLAUDE.md §4): name + start/end time required, end after start, and `shift_hours`
 * matching the start→end duration (the legacy client-side `matchShiftHours` rule, which
 * the legacy API never enforced server-side — closed here).
 */
import { z } from "zod";

import { durationMinutes, parseTimeToMinutes } from "@/lib/time";
import { paginationSchema } from "@/lib/validations";

/** Create form — full validation (name, times, derived hours). */
export const shiftFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Shift name is required")
      .max(255, "Keep the shift name to 255 characters"),
    start_time: z.string().trim().min(1, "Start time is required"),
    end_time: z.string().trim().min(1, "End time is required"),
    shift_hours: z.coerce
      .number({ message: "Shift hours is required" })
      .int()
      .positive("Shift hours is required"),
  })
  .superRefine((val, ctx) => {
    const start = parseTimeToMinutes(val.start_time);
    const end = parseTimeToMinutes(val.end_time);
    if (start === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["start_time"],
        message: "Enter a valid time.",
      });
    }
    if (end === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["end_time"],
        message: "Enter a valid time.",
      });
    }
    if (start !== null && end !== null) {
      const minutes = durationMinutes(start, end);
      /*
       * Half an hour out is a match; exactly half an hour is not a mismatch.
       *
       * `shift_hours` is a whole number and the box is read-only — the form
       * fills it from the times — so the rule is "the nearest hour". For an
       * exact half-hour span, 15:30 to 18:00, both neighbouring hours are 0.5
       * away and `>=` rejected each of them: no value passed, so a shift of
       * two and a half hours could never be saved by anybody, from the portal
       * or from the phone, with nothing on screen to change.
       */
      if (minutes <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["end_time"],
          message: "End time must be after start time",
        });
      } else if (Math.abs(minutes / 60 - val.shift_hours) > 0.5) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["shift_hours"],
          message: "Shift hours do not match the start and end times.",
        });
      }
    }
  });
export type ShiftFormInput = z.infer<typeof shiftFormSchema>;

/** Update — legacy only persists `name` (times are read-only in the edit modal). */
export const shiftUpdateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Shift name is required")
    .max(255, "Keep the shift name to 255 characters"),
});
export type ShiftUpdateInput = z.infer<typeof shiftUpdateSchema>;

/** Update payload for the mobile API (id in body, mirroring legacy `POST /update`). */
export const shiftApiUpdateSchema = shiftUpdateSchema.extend({
  id: z.coerce.number().int().positive(),
});

export const shiftListQuerySchema = paginationSchema.extend({
  /** Active = `is_active` + not soft-deleted; Inactive = deactivated (legacy tabs). */
  view: z.enum(["active", "inactive"]).default("active"),
});
export type ShiftListQuery = z.infer<typeof shiftListQuerySchema>;
