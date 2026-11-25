import "server-only";

/**
 * Forgot/reset password flow. Ports the legacy `password_resets` flow (CLAUDE.md §5),
 * but replaces the legacy hardcoded AES keys (CLAUDE.md §13) with a random token whose
 * SHA-256 hash is stored; the plaintext token is emailed.
 *
 * `password_resets` has no primary key (`@@ignore`d in Prisma), so it's accessed via raw
 * SQL — no DB structure change.
 */
import { createHash, randomBytes } from "node:crypto";

import { env } from "@/config/env";
import { ROUTES } from "@/config/routes";
import { logger } from "@/lib/logger";
import { hashPassword } from "@/server/auth/password";
import { db } from "@/server/db";
import { sendMail } from "@/server/email";
import { passwordResetEmail } from "@/server/email/templates";

const TOKEN_TTL_MS = 60 * 60 * 1000; // 60 minutes (legacy)

const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

/**
 * Always resolves successfully (no account enumeration). If the email exists, a reset
 * token is stored and a reset link is dispatched.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  const user = await db.users.findFirst({
    where: { email, deleted_at: null },
    select: { id: true },
  });
  if (!user) return;

  const token = randomBytes(32).toString("hex");
  const now = new Date();

  // Invalidate prior tokens, then store the hashed token.
  await db.$executeRaw`UPDATE password_resets SET status = 0 WHERE email = ${email}`;
  await db.$executeRaw`
    INSERT INTO password_resets (email, token, created_at, status, updated_at)
    VALUES (${email}, ${sha256(token)}, ${now}, 1, ${now})
  `;

  const resetUrl = `${env.NEXT_PUBLIC_APP_URL}${ROUTES.auth.login}?token=${token}&email=${encodeURIComponent(email)}`;

  // Email the reset link (SendGrid SMTP via the shared mailer). When email is unconfigured the
  // mailer no-ops; log the link so local/dev resets still work.
  const mail = passwordResetEmail(resetUrl);
  const result = await sendMail({
    to: email,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
  });
  if (!result.ok) {
    logger.info("Password reset link (email not delivered)", {
      email,
      resetUrl,
    });
  }
}

export type ResetResult = { ok: true } | { ok: false; message: string };

export async function resetPassword(
  email: string,
  token: string,
  newPassword: string,
): Promise<ResetResult> {
  const rows = await db.$queryRaw<
    { token: string; created_at: Date | null; status: number }[]
  >`
    SELECT token, created_at, status FROM password_resets
    WHERE email = ${email} AND status = 1
    ORDER BY created_at DESC
    LIMIT 1
  `;

  const record = rows[0];
  if (!record || record.token !== sha256(token)) {
    return {
      ok: false,
      message: "That reset link is no longer valid. Please ask for a new one.",
    };
  }
  if (
    !record.created_at ||
    Date.now() - record.created_at.getTime() > TOKEN_TTL_MS
  ) {
    return { ok: false, message: "This reset link has expired." };
  }

  const hashed = await hashPassword(newPassword);
  await db.users.updateMany({
    where: { email, deleted_at: null },
    data: { password: hashed, updated_at: new Date() },
  });
  await db.$executeRaw`UPDATE password_resets SET status = 0 WHERE email = ${email}`;

  return { ok: true };
}
