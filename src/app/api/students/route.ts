import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { resolveTeacherKidScope } from "@/server/scope";
import { studentListQuerySchema } from "@/features/students/schemas";
import { familyListFor } from "@/features/students/services/family-access";
import { listStudents } from "@/features/students/services/students.service";

export const dynamic = "force-dynamic";

/** POST /api/students — paginated student list (mirrors legacy `getStudentsList`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "students" });
  if (auth.response) return auth.response;

  const parsed = studentListQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const result = await listStudents(
    parsed.data,
    await resolveTeacherKidScope(auth.user),
  );
  return jsonOk(await familyListFor(auth.user, result), "OK");
});
