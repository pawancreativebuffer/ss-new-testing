import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { markTeacherSchema } from "@/features/attendance/schemas";
import { markTeacherAttendance } from "@/features/attendance/services/attendance.service";

/**
 * POST /api/attendance/teacher-store — mark/update a teacher's attendance for a date
 * (legacy `storeTeacherAttandance`). Signature upload is web-only.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: null });
  if (auth.response) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = markTeacherSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const id = await markTeacherAttendance(
    parsed.data,
    auth.user.id,
    undefined,
    auth.user,
  );
  return jsonOk({ id }, "Attendance marked successfully!");
});
