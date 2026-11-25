import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { teacherSummaryQuerySchema } from "@/features/attendance/schemas";
import { teacherAttendanceSummary } from "@/features/attendance/services/attendance.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/attendance/teacher-summary — staff attendance shaped for a chart.
 *
 * One entry per day in the span with the number of staff who signed in, plus
 * today's count and the size of the staff to read it against. The list endpoint
 * answers with sessions; drawing a month from those would mean pulling every
 * row down to the phone and counting there.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAdminApi(request, {
    module: "staff_attendance",
    needed: "read",
  });
  if (auth.response) return auth.response;

  const parsed = teacherSummaryQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  return jsonOk(await teacherAttendanceSummary(parsed.data), "OK");
});
