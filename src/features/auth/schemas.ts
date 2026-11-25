/**
 * Zod schemas for the auth module — shared by web server actions and API route handlers.
 * Composes the shared primitives in `@/lib/validations`.
 */
import { z } from "zod";

import {
  emailSchema,
  otpSchema,
  passwordSchema,
  phoneSchema,
} from "@/lib/validations";

/** Web/API password login: accept an email OR username as the identifier. */
export const loginSchema = z.object({
  identifier: z.string().min(1, "Enter your email or username"),
  password: z.string().min(1, "Enter your password"),
});
export type LoginInput = z.infer<typeof loginSchema>;

/** Mobile API login mirrors the legacy `app-login` (username or email + password). */
export const apiLoginSchema = z
  .object({
    username: z.string().min(1).optional(),
    email: emailSchema.optional(),
    password: z.string().min(1, "Password is required"),
  })
  .refine((d) => !!d.username || !!d.email, {
    message: "Enter your username or email.",
    path: ["username"],
  });
export type ApiLoginInput = z.infer<typeof apiLoginSchema>;

export const otpSendSchema = z.object({ phone: phoneSchema });
export type OtpSendInput = z.infer<typeof otpSendSchema>;

export const otpVerifySchema = z.object({
  phone: phoneSchema,
  code: otpSchema,
  /** "Keep me signed in" — see `REMEMBER_ME_MAX_AGE_SECONDS`. */
  remember: z.coerce.boolean().optional().default(false),
});
export type OtpVerifyInput = z.infer<typeof otpVerifySchema>;

/**
 * "Is the person I am typing in already on the books across the line?"
 *
 * The number is the question, so it is required and held to the same shape as
 * the one the login is built on — half a number recognises nobody. The address
 * is sent when the form has one, for the family whose number has changed since
 * their first child was enrolled, and it is left out rather than sent blank.
 */
export const existingAccountSchema = z.object({
  adding: z.enum(["staff", "parent"]),
  phone: phoneSchema,
  email: z.union([z.literal(""), emailSchema]).optional(),
});
export type ExistingAccountInput = z.infer<typeof existingAccountSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    token: z.string().min(1),
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string().min(1),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
