import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { canReadKid } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { markStudentSchema } from "@/features/attendance/schemas";
import { markStudentAttendance } from "@/features/attendance/services/attendance.service";

/**
 * POST /api/attendance/store — mark/update a student's attendance for a date
 * (legacy `store`). Signature image upload is web-only; the JSON API stores
 * status + in/out times (CLAUDE.md §4 deferred-image note).
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "student_attendance",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = markStudentSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  /* A teacher works with the children on their own roster; the office with
     anyone. The id in the request is the child, so it is the child that is
     asked about — the same rule the record's own endpoints apply. */
  if (
    !(await canReadKid(auth.user, parsed.data.student_id, "student_attendance"))
  )
    return jsonError(
      "This student's records are open to their family and their own teachers only.",
      403,
    );

  const id = await markStudentAttendance(parsed.data, auth.user.id);
  return jsonOk({ id }, "Attendance marked successfully!");
});
