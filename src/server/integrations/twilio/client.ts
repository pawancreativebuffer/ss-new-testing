import "server-only";

/**
 * Twilio client + Verify helpers (SMS OTP). Ports the legacy `TwilioService`
 * (CLAUDE.md §5/§8) to the official `twilio` SDK.
 *
 * Returns a typed result instead of throwing so the OTP service can map failures to
 * user-facing messages. If Twilio isn't configured, helpers report `configured: false`.
 */
import twilio, { type Twilio } from "twilio";

import { env } from "@/config/env";

let cached: Twilio | null | undefined;

function getClient(): Twilio | null {
  if (cached !== undefined) return cached;
  cached =
    env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN
      ? twilio(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN)
      : null;
  return cached;
}

export function isTwilioConfigured(): boolean {
  return !!(
    env.TWILIO_ACCOUNT_SID &&
    env.TWILIO_AUTH_TOKEN &&
    env.TWILIO_VERIFY_SID
  );
}

/** Normalize a 10-digit local phone to E.164 using DEFAULT_COUNTRY_CODE. */
export function toE164(localDigits: string): string {
  const digits = localDigits.replace(/\D/g, "");
  if (localDigits.startsWith("+")) return localDigits;
  return `${env.DEFAULT_COUNTRY_CODE}${digits}`;
}

export interface VerifyResult {
  configured: boolean;
  ok: boolean;
  status?: string;
  sid?: string;
  /** Twilio's own words — for the log, never for the person signing in. */
  error?: string;
  /** Twilio's error number, when it gave one (e.g. 60203, too many sends). */
  errorCode?: number;
}

/** The error number on a Twilio failure, if it carries one. */
function codeOf(error: unknown): number | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "number" ? code : undefined;
}

export async function sendVerification(
  toE164Phone: string,
): Promise<VerifyResult> {
  const client = getClient();
  if (!client || !env.TWILIO_VERIFY_SID) {
    return { configured: false, ok: false, error: "Twilio is not configured." };
  }
  try {
    const v = await client.verify.v2
      .services(env.TWILIO_VERIFY_SID)
      .verifications.create({ to: toE164Phone, channel: "sms" });
    return {
      configured: true,
      ok: v.status === "pending",
      status: v.status,
      sid: v.sid,
    };
  } catch (error) {
    return {
      configured: true,
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "We could not send the code just now. Please try again.",
      errorCode: codeOf(error),
    };
  }
}

export async function checkVerification(
  toE164Phone: string,
  code: string,
): Promise<VerifyResult> {
  const client = getClient();
  if (!client || !env.TWILIO_VERIFY_SID) {
    return { configured: false, ok: false, error: "Twilio is not configured." };
  }
  try {
    const check = await client.verify.v2
      .services(env.TWILIO_VERIFY_SID)
      .verificationChecks.create({ to: toE164Phone, code });
    return {
      configured: true,
      ok: check.status === "approved",
      status: check.status,
    };
  } catch (error) {
    return {
      configured: true,
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "We could not check that code just now. Please try again.",
      errorCode: codeOf(error),
    };
  }
}

/**
 * Can the school send a plain SMS of its own?
 *
 * Verify (the OTP) is a different product with its own credentials, so being
 * able to send a code says nothing about being able to send a sentence.
 */
export function canSendSms(): boolean {
  return !!(
    env.TWILIO_ACCOUNT_SID &&
    env.TWILIO_AUTH_TOKEN &&
    (env.TWILIO_FROM_NUMBER || env.TWILIO_MESSAGING_SERVICE_SID)
  );
}

export interface SmsResult {
  configured: boolean;
  ok: boolean;
  sid?: string;
  error?: string;
}

/**
 * One text message, sent as the school.
 *
 * Never throws: a message that cannot be sent is reported, because the things
 * that send these — a nightly job, a nudge about an unread chat — must not fall
 * over because one number is unreachable.
 */
export async function sendSms(
  toE164Phone: string,
  body: string,
): Promise<SmsResult> {
  const client = getClient();
  if (!client || !canSendSms()) {
    return { configured: false, ok: false, error: "SMS is not configured." };
  }
  try {
    const message = await client.messages.create({
      to: toE164Phone,
      body,
      ...(env.TWILIO_MESSAGING_SERVICE_SID
        ? { messagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID }
        : { from: env.TWILIO_FROM_NUMBER as string }),
    });
    return { configured: true, ok: true, sid: message.sid };
  } catch (error) {
    return {
      configured: true,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
