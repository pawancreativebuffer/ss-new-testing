import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { canReadKid } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { markAbsentSchema } from "@/features/attendance/schemas";
import { markStudentAbsent } from "@/features/attendance/services/attendance.service";

/** POST /api/attendance/mark-absent — record a student absent (legacy `markAbsent`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "student_attendance",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = markAbsentSchema.safeParse(body);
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

  const id = await markStudentAbsent(parsed.data, auth.user.id);
  return jsonOk({ id }, "Attendance marked successfully!");
});
