import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { skillListQuerySchema } from "@/features/assessments/schemas";
import { listSkills } from "@/features/assessments/services/skills.service";

export const dynamic = "force-dynamic";

/** POST /api/skill/list — paginated Skills/Types (mirrors legacy `SkillController@list`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "goal_setup" });
  if (auth.response) return auth.response;

  const parsed = skillListQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  return jsonOk(await listSkills(parsed.data), "OK");
});
