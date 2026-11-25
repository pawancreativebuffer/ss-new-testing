import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { resolveTeacherKidScope } from "@/server/scope";
import { studentAttendanceQuerySchema } from "@/features/attendance/schemas";
import { listStudentAttendance } from "@/features/attendance/services/attendance.service";

export const dynamic = "force-dynamic";

/** POST /api/attendance/student-list — student attendance for a date (legacy `index`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "student_attendance",
  });
  if (auth.response) return auth.response;

  const parsed = studentAttendanceQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const result = await listStudentAttendance(
    parsed.data,
    await resolveTeacherKidScope(auth.user, "student_attendance"),
  );
  return jsonOk(result, "OK");
});
