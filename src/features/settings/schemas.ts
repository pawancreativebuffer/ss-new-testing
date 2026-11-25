/**
 * Zod schemas for Settings / Profile — shared by the web forms, server actions, and the
 * `/api/profile` route handlers. Mirrors the legacy `SettingsController` validation
 * (name required, valid email, optional 10-digit phone) plus the password-reset check.
 */
import { z } from "zod";

import {
  birthDateSchema,
  emailSchema,
  paginationSchema,
  phoneSchema,
  zipSchema,
} from "@/lib/validations";

const optionalText = z.string().trim().max(255).optional().nullable();

/** Optional phone — blank allowed; otherwise must be a valid US (NANP) number. */
const optionalPhone = z.union([z.literal(""), phoneSchema]).optional();

export const profileFormSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: emailSchema,
  phone: optionalPhone,
  // Teacher-only fields (ignored for non-teachers).
  gender: optionalText,
  dob: birthDateSchema,
  joining_date: optionalText,
  experience: optionalText,
  qualification: optionalText,
  address: optionalText,
  city: optionalText,
  state: optionalText,
  country: optionalText,
  zipcode: zipSchema,
});
export type ProfileFormInput = z.infer<typeof profileFormSchema>;

export const passwordChangeSchema = z
  .object({
    current_password: z.string().min(1, "Enter your current password"),
    password: z.string().min(8, "Password must be at least 8 characters"),
    password_confirmation: z.string().min(1, "Confirm your new password"),
  })
  .refine((d) => d.password === d.password_confirmation, {
    path: ["password_confirmation"],
    message: "Passwords do not match",
  });
export type PasswordChangeInput = z.infer<typeof passwordChangeSchema>;

export const profileRequestQuerySchema = paginationSchema.extend({
  status: z.coerce.number().int().optional(),
});
export type ProfileRequestQuery = z.infer<typeof profileRequestQuerySchema>;
