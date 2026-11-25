import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { resolveTeacherKidScope } from "@/server/scope";
import { absentAttendanceQuerySchema } from "@/features/attendance/schemas";
import { listAbsentAttendance } from "@/features/attendance/services/attendance.service";

export const dynamic = "force-dynamic";

/** POST /api/attendance/absent — absent students on a date (legacy `absentindex`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "student_attendance",
  });
  if (auth.response) return auth.response;

  const parsed = absentAttendanceQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const result = await listAbsentAttendance(
    parsed.data,
    await resolveTeacherKidScope(auth.user, "student_attendance"),
  );
  return jsonOk(result, "OK");
});
