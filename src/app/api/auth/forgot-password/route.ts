import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { forgotPasswordSchema } from "@/features/auth/schemas";
import { requestPasswordReset } from "@/features/auth/services/reset.service";

/** POST /api/auth/forgot-password — always returns success (no account enumeration). */
export const POST = apiHandler(async (request: Request) => {
  const body = await request.json().catch(() => null);
  const parsed = forgotPasswordSchema.safeParse(body);
  if (!parsed.success) return jsonError("Enter a valid email address.", 422);

  await requestPasswordReset(parsed.data.email);
  return jsonOk({}, "If the email exists, a reset link has been sent.");
});
