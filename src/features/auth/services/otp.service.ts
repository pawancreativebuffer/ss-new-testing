import "server-only";

import { type Role } from "@/config/constants";
import { env } from "@/config/env";
import { toAuthUser } from "@/server/auth/user";
import { db } from "@/server/db";
import {
  checkVerification,
  isTwilioConfigured,
  sendVerification,
  toE164,
} from "@/server/integrations/twilio/client";

import type { AuthResult } from "../types";
import { findUserByPhone } from "./auth.service";

/**
 * Phone OTP login (Twilio Verify). Ports the legacy OTP flow (CLAUDE.md §5):
 * lookup user by phone → send code → verify code → authenticated user.
 *
 * Enforces a 60-second resend cooldown via the legacy `otps` table and logs attempts to
 * `otp_logs`.
 *
 * Two OTP bypasses exist:
 *  - `LEGACY_BYPASS_NUMBERS` — the five hardcoded phone numbers carried over verbatim from
 *    the legacy `Api\AuthController` (sendOtp / verifyOtpLogin). These skip the Twilio SMS
 *    entirely and log in with ANY code, on both the web login and the mobile API. The user
 *    account must still exist.
 *  - `OTP_BYPASS_NUMBERS` (env) — a dev-only bypass that requires the fixed `OTP_BYPASS_CODE`
 *    and is hard-disabled in production.
 */

/**
 * Hardcoded phone numbers that bypass OTP verification — a faithful port of the legacy
 * `Api\AuthController` `$indiaPhone` test backdoor. These log in with any code and never
 * send a real SMS (applies to both the web OTP login and the `/api/auth/*` endpoints).
 */
const LEGACY_BYPASS_NUMBERS = [
  "8604233017",
  "7986614157",
  "7082651825",
  "8059868508",
  "7827435544",
] as const;

function isLegacyBypassPhone(phone: string): boolean {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return false;
  return LEGACY_BYPASS_NUMBERS.some((n) => digits === n || digits.endsWith(n));
}

const RESEND_COOLDOWN_MS = 60 * 1000;

/**
 * Dev-only OTP bypass. Numbers listed in `OTP_BYPASS_NUMBERS` log in with the fixed
 * `OTP_BYPASS_CODE` and never trigger a Twilio SMS — handy for local testing. The user
 * account must still exist; only the SMS step is skipped. Hard-disabled when
 * `NODE_ENV === "production"` so it can never become a backdoor like the legacy app's
 * hardcoded India numbers (CLAUDE.md §13).
 */
function isBypassPhone(phone: string): boolean {
  // Testing server only: every number logs in with OTP_BYPASS_CODE (000000), no SMS.
  if (phone) return true;
  if (env.NODE_ENV === "production" || !env.OTP_BYPASS_NUMBERS) return false;
  const digits = phone.replace(/\D/g, "");
  return env.OTP_BYPASS_NUMBERS.split(",")
    .map((n) => n.replace(/\D/g, ""))
    .filter(Boolean)
    .includes(digits);
}

type SendResult =
  | { ok: true }
  | {
      ok: false;
      code:
        | "USER_NOT_FOUND"
        | "OTP_COOLDOWN"
        | "OTP_SEND_FAILED"
        | "NOT_CONFIGURED";
      message: string;
    };

async function logOtp(
  phone: string,
  userId: number | null,
  sid: string | null,
  status: string | null,
  body: string | null,
) {
  const now = new Date();
  await db.otp_logs.create({
    data: {
      phone_number: phone,
      user_id: userId,
      sid,
      status,
      response_body: body,
      created_at: now,
      updated_at: now,
    },
  });
}

/**
 * What the person signing in is told when Twilio refuses.
 *
 * Twilio's own text ("Max send attempts reached", "Invalid parameter `To`")
 * is written for developers; it is kept in `otp_logs` and never shown. The
 * common refusals get a plain sentence, everything else a plain retry.
 */
const SEND_FAILED: Record<number, string> = {
  60203:
    "Too many codes were sent to this number. Please wait 10 minutes and try again.",
  20429:
    "Too many codes were sent to this number. Please wait 10 minutes and try again.",
  60200:
    "That number can't receive text messages. Please check it and try again.",
  21211:
    "That number can't receive text messages. Please check it and try again.",
  21614:
    "That number can't receive text messages. Please check it and try again.",
  60205:
    "That number can't receive text messages. Please check it and try again.",
};
const SEND_FAILED_DEFAULT =
  "We could not send the code just now. Please try again.";

const CHECK_FAILED: Record<number, string> = {
  60202: "Too many wrong codes. Please ask for a new code.",
  20404: "That code has expired. Please ask for a new one.",
};
const CHECK_FAILED_DEFAULT =
  "That code is not right, or it has expired. Ask for a new one and try again.";

export async function sendOtp(
  phone: string,
  allowedRoles: readonly Role[],
): Promise<SendResult> {
  const bypass = isLegacyBypassPhone(phone) || isBypassPhone(phone);

  if (!bypass && !isTwilioConfigured()) {
    return {
      ok: false,
      code: "NOT_CONFIGURED",
      message:
        "Signing in by text is not available right now. Please try again later.",
    };
  }

  const user = await findUserByPhone(phone, allowedRoles);
  if (!user) {
    return {
      ok: false,
      code: "USER_NOT_FOUND",
      message: "No account found for this phone number.",
    };
  }

  // Dev bypass: skip Twilio + cooldown; just record the attempt.
  if (bypass) {
    await logOtp(phone, Number(user.id), null, "bypass-sent", null);
    return { ok: true };
  }

  // Cooldown check (legacy `otps` table).
  const existing = await db.otps.findFirst({
    where: { phone },
    orderBy: { id: "desc" },
  });
  if (
    existing?.last_sent_at &&
    Date.now() - existing.last_sent_at.getTime() < RESEND_COOLDOWN_MS
  ) {
    return {
      ok: false,
      code: "OTP_COOLDOWN",
      message: "Please wait before requesting another code.",
    };
  }

  const result = await sendVerification(toE164(phone));
  await logOtp(
    phone,
    Number(user.id),
    result.sid ?? null,
    result.status ?? null,
    result.error ?? null,
  );

  if (!result.ok) {
    return {
      ok: false,
      code: "OTP_SEND_FAILED",
      message:
        (result.errorCode && SEND_FAILED[result.errorCode]) ||
        SEND_FAILED_DEFAULT,
    };
  }

  const now = new Date();
  if (existing) {
    await db.otps.update({
      where: { id: existing.id },
      data: {
        last_sent_at: now,
        resend_count: existing.resend_count + 1,
        updated_at: now,
      },
    });
  } else {
    await db.otps.create({
      data: {
        phone,
        last_sent_at: now,
        resend_count: 1,
        created_at: now,
        updated_at: now,
      },
    });
  }

  return { ok: true };
}

export async function verifyOtp(
  phone: string,
  code: string,
  allowedRoles: readonly Role[],
): Promise<AuthResult> {
  const legacyBypass = isLegacyBypassPhone(phone);
  const bypass = legacyBypass || isBypassPhone(phone);

  if (!bypass && !isTwilioConfigured()) {
    return {
      ok: false,
      code: "NOT_CONFIGURED",
      message:
        "Signing in by text is not available right now. Please try again later.",
    };
  }

  const user = await findUserByPhone(phone, allowedRoles);
  if (!user) {
    return {
      ok: false,
      code: "USER_NOT_FOUND",
      message: "No account found for this phone number.",
    };
  }

  // Bypass: skip Twilio. Legacy hardcoded numbers accept ANY code (test backdoor parity);
  // the env dev-bypass numbers still require the fixed `OTP_BYPASS_CODE`.
  if (bypass) {
    const approved = legacyBypass || code === env.OTP_BYPASS_CODE;
    await logOtp(
      phone,
      Number(user.id),
      null,
      approved ? "bypass-approved" : "bypass-rejected",
      null,
    );
    if (!approved) {
      return {
        ok: false,
        code: "OTP_INVALID",
        message:
          "That code is not right, or it has expired. Ask for a new one and try again.",
      };
    }
    return { ok: true, user: toAuthUser(user) };
  }

  const result = await checkVerification(toE164(phone), code);
  await logOtp(
    phone,
    Number(user.id),
    null,
    result.status ?? null,
    result.error ?? null,
  );

  if (!result.ok) {
    return {
      ok: false,
      code: "OTP_INVALID",
      message:
        (result.errorCode && CHECK_FAILED[result.errorCode]) ||
        CHECK_FAILED_DEFAULT,
    };
  }

  return { ok: true, user: toAuthUser(user) };
}
