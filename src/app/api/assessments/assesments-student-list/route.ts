import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { assessmentStudentsQuerySchema } from "@/features/assessments/schemas";
import { listAssessmentStudents } from "@/features/assessments/services/assessments.service";

export const dynamic = "force-dynamic";

/** POST /api/assessments/assesments-student-list — kids with goals in the period. */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "goal_assessments",
  });
  if (auth.response) return auth.response;

  const parsed = assessmentStudentsQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  return jsonOk(await listAssessmentStudents(parsed.data, auth.user), "OK");
});
