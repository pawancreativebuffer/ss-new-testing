import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { teacherAttendanceQuerySchema } from "@/features/attendance/schemas";
import { listTeacherAttendance } from "@/features/attendance/services/attendance.service";

export const dynamic = "force-dynamic";

/** POST /api/attendance/teacher-list — teacher attendance rows (legacy `teacherAttendanceList`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: null });
  if (auth.response) return auth.response;

  const parsed = teacherAttendanceQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const result = await listTeacherAttendance(parsed.data, auth.user);
  return jsonOk(result, "OK");
});
