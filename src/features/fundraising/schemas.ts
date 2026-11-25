/**
 * Zod schemas for the Fundraising feature — shared by the event form, server actions, and the
 * list queries. Mirrors the legacy `EventController@store/updateEvent` text fields (name
 * required; the rest optional) and the website-donations list query.
 */
import { z } from "zod";

import { paginationSchema, ZIP_MESSAGE } from "@/lib/validations";

/*
 * Two sizes, because the columns are two sizes: most of this event is
 * VarChar(255) and only `donation_text` is TEXT. A heading between 255 and the
 * 2000 everything used to be allowed was taken by the form and refused by the
 * database, which the page could only show as "something went wrong".
 */
const LINE_MAX = 255;
const line = z
  .string()
  .trim()
  .max(LINE_MAX, `Keep this to ${LINE_MAX} characters`)
  .optional()
  .nullable();
const text = z.string().trim().max(2000).optional().nullable();

export const eventListQuerySchema = paginationSchema;
export type EventListQuery = z.infer<typeof eventListQuerySchema>;

export const websiteDonationListQuerySchema = paginationSchema;
export type WebsiteDonationListQuery = z.infer<
  typeof websiteDonationListQuerySchema
>;

/** Event create/edit text fields (images travel as FormData file parts). */
export const eventFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Event name is required")
    .max(LINE_MAX, `Keep the event name to ${LINE_MAX} characters`),
  date: z.string().trim().max(40).optional().nullable(),
  start_time: z.string().trim().max(20).optional().nullable(),
  end_time: z.string().trim().max(20).optional().nullable(),
  address: line,
  city: z.string().trim().max(120).optional().nullable(),
  state: z.string().trim().max(120).optional().nullable(),
  country: z.string().trim().max(120).optional().nullable(),
  /*
   * The column is a number, so the value is one — but it is still a zip, and
   * the same five-to-nine rule applies as everywhere else in the product. A
   * number cannot hold a leading zero, which is why this one is checked by its
   * digits rather than by its size.
   */
  zip_code: z.coerce
    .number()
    .int()
    .refine(
      (v) => String(Math.abs(v)).length >= 5 && String(Math.abs(v)).length <= 9,
      ZIP_MESSAGE,
    )
    .optional()
    .nullable(),
  goal_total_amount: z.coerce
    .number()
    .int()
    .nonnegative()
    .optional()
    .nullable(),
  main_heading: line,
  sub_heading: line,
  donation_text: text,
});
export type EventFormInput = z.infer<typeof eventFormSchema>;

export const eventImageFieldSchema = z.enum([
  "background_image",
  "banner_image",
  "banner_image2",
  "donation_image",
]);
