import "server-only";

/**
 * Email delivery (Phase 9) — replaces the legacy SendGrid SMTP + Blade-markdown Mailables
 * (CLAUDE.md §8/§14, from `team@superschool.org`). Uses `nodemailer`; by default it talks to
 * SendGrid SMTP via `SENDGRID_API_KEY` (user `apikey`), but any provider works through the
 * `SMTP_*` overrides. Gracefully no-ops (logged) when nothing is configured, and records every
 * attempt to the legacy `email_logs` table.
 */
import type { Transporter } from "nodemailer";

import { env } from "@/config/env";
import { logger } from "@/lib/logger";
import { db } from "@/server/db";

let cached: Transporter | null | undefined;

async function getTransport(): Promise<Transporter | null> {
  if (cached !== undefined) return cached;
  const nodemailer = (await import("nodemailer")).default;

  if (env.SMTP_HOST) {
    cached = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT ?? 587,
      secure: (env.SMTP_PORT ?? 587) === 465,
      auth:
        env.SMTP_USER && env.SMTP_PASS
          ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
          : undefined,
    });
  } else if (env.SENDGRID_API_KEY) {
    cached = nodemailer.createTransport({
      host: "smtp.sendgrid.net",
      port: 587,
      secure: false,
      auth: { user: "apikey", pass: env.SENDGRID_API_KEY },
    });
  } else {
    cached = null;
  }
  return cached;
}

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text?: string;
  attachments?: {
    filename: string;
    content: Uint8Array;
    contentType?: string;
  }[];
}

export interface MailResult {
  configured: boolean;
  ok: boolean;
  error?: string;
}

async function logEmail(
  to: string,
  subject: string,
  status: string,
  error?: string,
) {
  try {
    const now = new Date();
    await db.email_logs.create({
      data: {
        recipient: to,
        subject,
        status,
        error_message: error ?? null,
        created_at: now,
        updated_at: now,
      },
    });
  } catch {
    // email_logs is best-effort observability; never let it break a send.
  }
}

/** Send one email. Never throws — returns a typed result so callers can degrade gracefully. */
export async function sendMail(message: MailMessage): Promise<MailResult> {
  const transport = await getTransport();
  const from = env.MAIL_FROM_ADDRESS
    ? `${env.MAIL_FROM_NAME} <${env.MAIL_FROM_ADDRESS}>`
    : undefined;

  if (!transport || !from) {
    logger.info("Email not configured; skipping send", {
      to: message.to,
      subject: message.subject,
    });
    await logEmail(message.to, message.subject, "not-configured");
    return { configured: false, ok: false, error: "Email is not configured." };
  }

  try {
    await transport.sendMail({
      from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      attachments: message.attachments?.map((a) => ({
        filename: a.filename,
        content: Buffer.from(a.content),
        contentType: a.contentType,
      })),
    });
    await logEmail(message.to, message.subject, "sent");
    return { configured: true, ok: true };
  } catch (error) {
    const msg =
      error instanceof Error
        ? error.message
        : "We could not send that email just now. Please try again.";
    logger.error("Email send failed", { to: message.to, error: msg });
    await logEmail(message.to, message.subject, "failed", msg);
    return { configured: true, ok: false, error: msg };
  }
}
