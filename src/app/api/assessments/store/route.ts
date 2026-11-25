import { ROLE } from "@/config/constants";
import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { canReadKid } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { saveAssessmentsSchema } from "@/features/assessments/schemas";
import { saveAssessments } from "@/features/assessments/services/assessments.service";

export const dynamic = "force-dynamic";

/** POST /api/assessments/store — create/update assessments + trials (legacy `store`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "goal_assessments",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const parsed = saveAssessmentsSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  /* A written role records for the children within its reach, as on the web. */
  if (auth.user.role === ROLE.CUSTOM) {
    for (const kidId of new Set(parsed.data.assessments.map((a) => a.kid_id))) {
      if (!(await canReadKid(auth.user, kidId, "goal_assessments")))
        return jsonError("This student isn't in your reach.", 403);
    }
  }
  await saveAssessments(parsed.data, auth.user.id);
  return jsonOk({ ok: true }, "Task added successfully.");
});
