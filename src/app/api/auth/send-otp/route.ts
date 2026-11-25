import { ROLE } from "@/config/constants";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { otpSendSchema } from "@/features/auth/schemas";
import { sendOtp } from "@/features/auth/services/otp.service";

/** Roles allowed to use OTP login on the mobile app (legacy: staff, students, parents). */
const API_OTP_ROLES = [
  ROLE.TEACHER,
  ROLE.KID,
  ROLE.SCHOOL_ADMIN,
  ROLE.PARENT,
  /* Staff under a written role: the app asks `/api/auth/access` for what the
     role reaches. */
  ROLE.CUSTOM,
] as const;

/** POST /api/auth/send-otp — send a Twilio Verify code to a registered phone. */
export const POST = apiHandler(async (request: Request) => {
  const body = await request.json().catch(() => null);
  const parsed = otpSendSchema.safeParse(body);
  if (!parsed.success)
    return jsonError("Enter a valid 10-digit phone number.", 422);

  const result = await sendOtp(parsed.data.phone, API_OTP_ROLES);
  if (result.ok) return jsonOk({}, "OTP sent successfully");

  const status =
    result.code === "USER_NOT_FOUND"
      ? 404
      : result.code === "OTP_COOLDOWN"
        ? 429
        : result.code === "NOT_CONFIGURED"
          ? 503
          : 502;
  return jsonError(result.message, status);
});
