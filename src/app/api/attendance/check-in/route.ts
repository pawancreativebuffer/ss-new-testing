import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { staffCheckInSchema } from "@/features/attendance/schemas";
import { processCheckIn } from "@/features/attendance/services/staff-check-in.service";

/** Client IP from the standard proxy headers (best-effort). */
function clientIp(request: Request): string | null {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]?.trim() ?? null;
  return request.headers.get("x-real-ip");
}

/**
 * POST /api/attendance/check-in — a member of staff checking in or out by location, with a
 * signature, as a parent drops off and picks up. Validation (accuracy → geofence) lives in
 * the service; this handler just resolves the user + request metadata. Always returns 200
 * with an `{ ok, status, message, failure_reason, distance }` envelope.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: null });
  if (auth.response) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = staffCheckInSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const result = await processCheckIn(parsed.data, {
    userId: auth.user.id,
    ipAddress: clientIp(request),
    userAgent: request.headers.get("user-agent"),
  });
  return jsonOk(result, result.message);
});
