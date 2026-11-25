/**
 * Zod schemas for the Calendar feature — shared by the web forms/actions and the API route
 * handlers. The calendar `data` is a free-form JSON object (the legacy builder's payload); the
 * portal form sends a structured subset (title, session, first day, special days).
 */
import { z } from "zod";

import { paginationSchema } from "@/lib/validations";

const specialDay = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date."),
  types: z.array(z.string().trim().min(1)).min(1, "Add at least one type"),
});

/** Structured calendar payload from the portal form. */
export const calendarFormSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Title is required")
    .max(255, "Keep the title to 255 characters"),
  session: z.string().trim().optional().nullable(),
  first_day_of_school: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date.")
    .optional()
    .nullable(),
  special_days: z.array(specialDay).optional().default([]),
});
export type CalendarFormInput = z.infer<typeof calendarFormSchema>;

export const calendarUpdateSchema = calendarFormSchema.extend({
  id: z.coerce.number().int().positive(),
});
export type CalendarUpdateInput = z.infer<typeof calendarUpdateSchema>;

export const calendarStatusSchema = z.object({
  id: z.coerce.number().int().positive(),
  status: z.coerce.number().int().min(0).max(1),
});

export const calendarListQuerySchema = paginationSchema;

/* ------------------------------ custom events ------------------------------ */

// `type` is derived from the label server-side (legacy `generateTypeFromLabel`), not entered.
export const customEventStoreSchema = z.object({
  label: z.string().trim().min(1, "Label is required").max(255),
  color: z.string().trim().min(1, "Color is required").max(20),
});
export type CustomEventStoreInput = z.infer<typeof customEventStoreSchema>;

export const customEventUpdateSchema = customEventStoreSchema.extend({
  id: z.coerce.number().int().positive(),
});
export type CustomEventUpdateInput = z.infer<typeof customEventUpdateSchema>;

/** Active / Inactive tab list query for the custom-events table. */
export const customEventListQuerySchema = paginationSchema.extend({
  view: z.enum(["active", "inactive"]).default("active"),
});
export type CustomEventListQuery = z.infer<typeof customEventListQuerySchema>;
