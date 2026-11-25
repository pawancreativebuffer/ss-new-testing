import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk } from "@/server/http";
import { promptLevels } from "@/features/goals/services/goals.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/goals/prompt-levels — IND, GP, VP, PP, FP and what each is worth.
 *
 * In a table rather than in the app, so a school that adds a level does not
 * need a release to score it.
 */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: ["goal_week", "goal_assessments", "goal_setup"],
  });
  if (auth.response) return auth.response;
  return jsonOk(await promptLevels(), "OK");
});
