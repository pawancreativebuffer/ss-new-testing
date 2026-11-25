"use server";

/**
 * Web auth server actions (called from client forms). On success they create the session
 * cookie and `redirect()` to the tier's landing page; on expected failure they return a
 * `{ error }` object for the form to display.
 */
import { redirect } from "next/navigation";

import { ROLE, SCHOOL_PORTAL_ROLES, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import {
  createSession,
  destroySession,
  getCurrentUser,
} from "@/server/auth/session";

import type { ExistingAccount } from "./lib/account-match";
import {
  existingAccountSchema,
  forgotPasswordSchema,
  loginSchema,
  otpSendSchema,
  otpVerifySchema,
  resetPasswordSchema,
} from "./schemas";
import { authenticate } from "./services/auth.service";
import {
  accountAcrossTheLineFrom,
  accountToSwitchTo,
  linkedAccountsFor,
  type LinkedAccount,
} from "./services/linked-accounts.service";
import { sendOtp, verifyOtp } from "./services/otp.service";
import { requestPasswordReset, resetPassword } from "./services/reset.service";
import type { LoginSurface } from "./types";

/** Web login surfaces (the mobile `api` surface is handled by route handlers). */
type WebSurface = Exclude<LoginSurface, "api">;

const LANDING: Record<WebSurface, string> = {
  "school-admin": ROUTES.schoolAdmin.dashboard,
  user: ROUTES.user.profile,
};

const LOGIN_PATH: Record<WebSurface, string> = {
  "school-admin": ROUTES.auth.schoolAdminLogin,
  user: ROUTES.auth.login,
};

/** Roles permitted to use OTP login on each web surface (phone-based, no password). */
const OTP_ROLES_BY_SURFACE: Record<WebSurface, readonly Role[]> = {
  "school-admin": [ROLE.TEACHER, ROLE.SCHOOL_ADMIN, ROLE.CUSTOM],
  user: [ROLE.FRONTEND_USER],
};

export type ActionState = { error?: string };

export async function loginAction(
  surface: WebSurface,
  input: { identifier: string; password: string; remember?: boolean },
): Promise<ActionState> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success)
    return { error: "Please check the details and try again." };

  const result = await authenticate({ ...parsed.data, surface });
  if (!result.ok) return { error: result.message };

  await createSession(result.user, input.remember ?? false);
  redirect(LANDING[surface]);
}

/**
 * The other account this person holds — staff who is also a parent, or the
 * reverse. Empty when there is nothing to switch to, and the menu shows nothing.
 */
export async function linkedAccountsAction(): Promise<LinkedAccount[]> {
  const user = await getCurrentUser();
  return user ? linkedAccountsFor(user.id) : [];
}

/**
 * Become the other account.
 *
 * The session cookie is replaced, so every page that follows is read as the new
 * role — a parent lands on the parent's own dashboard, and the whole flow
 * follows from there. Whether the switch is allowed is decided against the
 * database, never from what the browser sent.
 */
export async function switchAccountAction(
  userId: number,
): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user)
    return { error: "Your session has expired. Please sign in again." };

  const target = await accountToSwitchTo(user.id, userId);
  if (!target) return { error: "That account is not linked to yours." };

  /* Kept signed in: switching is not a new sign-in, and being asked to log in
     again on the way back would make it one. */
  await createSession(target, true);
  return {};
}

/**
 * Who the person being typed into a form already is here.
 *
 * The office adds a guardian and the school already employs her; it adds a
 * member of staff whose children are already on the roll. Nothing said so, and
 * the school ended up holding two unconnected records of one person. This is
 * what the guardian and staff forms ask as the number is typed.
 *
 * The school's own, never a family's: a parent must not be able to ask the
 * server who holds a phone number. It answers with a name and a role and
 * nothing else — never a number or an address it was not already given.
 */
export async function existingAccountAction(
  input: unknown,
): Promise<ExistingAccount | null> {
  const user = await getCurrentUser();
  if (!user || !SCHOOL_PORTAL_ROLES.includes(user.role as Role)) return null;

  const parsed = existingAccountSchema.safeParse(input);
  // Half a number is not a question — the form asks again on the next keystroke.
  if (!parsed.success) return null;

  return accountAcrossTheLineFrom(parsed.data.adding, {
    phone: parsed.data.phone,
    email: parsed.data.email || null,
  });
}

export async function logoutAction(surface: WebSurface = "school-admin") {
  await destroySession();
  redirect(LOGIN_PATH[surface]);
}

export async function sendOtpAction(
  surface: WebSurface,
  input: { phone: string },
): Promise<ActionState> {
  const parsed = otpSendSchema.safeParse(input);
  if (!parsed.success) return { error: "Enter a valid 10-digit phone number." };

  const result = await sendOtp(
    parsed.data.phone,
    OTP_ROLES_BY_SURFACE[surface],
  );
  if (result.ok) return {};
  /*
   * The school portal is for staff. A parent typing their own number was told
   * "No account found" — which is untrue, and leaves them thinking they were
   * never enrolled. They are pointed at the app instead, in words that are the
   * same whether the number is a parent's or nobody's, so it says nothing
   * about who is on the school's books.
   */
  if (surface === "school-admin" && result.code === "USER_NOT_FOUND") {
    return {
      error:
        "No staff account uses this number. Parents sign in on the Super School app.",
    };
  }
  return { error: result.message };
}

export async function verifyOtpAction(
  surface: WebSurface,
  input: { phone: string; code: string; remember?: boolean },
): Promise<ActionState> {
  const parsed = otpVerifySchema.safeParse(input);
  if (!parsed.success) return { error: "Enter the 6-digit code." };

  const result = await verifyOtp(
    parsed.data.phone,
    parsed.data.code,
    OTP_ROLES_BY_SURFACE[surface],
  );
  if (!result.ok) return { error: result.message };

  await createSession(result.user, parsed.data.remember);
  redirect(LANDING[surface]);
}

export async function forgotPasswordAction(input: {
  email: string;
}): Promise<ActionState & { sent?: boolean }> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) return { error: "Enter a valid email address." };

  await requestPasswordReset(parsed.data.email);
  // Always report success (no account enumeration).
  return { sent: true };
}

export async function resetPasswordAction(input: {
  token: string;
  email: string;
  password: string;
  confirmPassword: string;
}): Promise<ActionState & { ok?: boolean }> {
  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return {
      error:
        parsed.error.issues[0]?.message ??
        "Please check the details and try again.",
    };
  }

  const result = await resetPassword(
    parsed.data.email,
    parsed.data.token,
    parsed.data.password,
  );
  return result.ok ? { ok: true } : { error: result.message };
}
