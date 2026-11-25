import { ROLE } from "@/config/constants";
import { mintApiToken } from "@/server/auth/session";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { buildApiAuthPayload } from "@/features/auth/api-payload";
import { otpVerifySchema } from "@/features/auth/schemas";
import { verifyOtp } from "@/features/auth/services/otp.service";

const API_OTP_ROLES = [
  ROLE.TEACHER,
  ROLE.KID,
  ROLE.SCHOOL_ADMIN,
  ROLE.PARENT,
  /* Staff under a written role: the app asks `/api/auth/access` for what the
     role reaches. */
  ROLE.CUSTOM,
] as const;

/** POST /api/auth/verify-otp — verify the code and return a Bearer access token. */
export const POST = apiHandler(async (request: Request) => {
  const body = await request.json().catch(() => null);
  const parsed = otpVerifySchema.safeParse(body);
  if (!parsed.success) return jsonError("Enter the 6-digit code.", 422);

  const result = await verifyOtp(
    parsed.data.phone,
    parsed.data.code,
    API_OTP_ROLES,
  );
  if (!result.ok) {
    return jsonError(
      result.message,
      result.code === "USER_NOT_FOUND" ? 404 : 401,
    );
  }

  const token = await mintApiToken(result.user, parsed.data.remember);
  return jsonOk(
    buildApiAuthPayload(result.user, token),
    "User logged in successfully",
  );
});
