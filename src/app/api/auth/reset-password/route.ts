import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { resetPasswordSchema } from "@/features/auth/schemas";
import { resetPassword } from "@/features/auth/services/reset.service";

/** POST /api/auth/reset-password — set a new password using a valid reset token. */
export const POST = apiHandler(async (request: Request) => {
  const body = await request.json().catch(() => null);
  const parsed = resetPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      parsed.error?.issues[0]?.message ??
        "Please check the details and try again.",
      422,
    );
  }

  const result = await resetPassword(
    parsed.data.email,
    parsed.data.token,
    parsed.data.password,
  );
  return result.ok
    ? jsonOk({}, "Password updated successfully")
    : jsonError(result.message, 400);
});
