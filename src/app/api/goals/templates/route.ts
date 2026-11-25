import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk, validationError } from "@/server/http";
import { templateListQuerySchema } from "@/features/goals/schemas";
import { listTemplates } from "@/features/goals/services/goals.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/goals/templates — the school's reusable goal definitions.
 *
 * A POST although it only reads: the filters travel in the body, as they do on
 * every other list in this API.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: ["goal_setup", "goal_assessments"],
  });
  if (auth.response) return auth.response;

  const parsed = templateListQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success) return validationError(parsed.error);

  return jsonOk(await listTemplates(parsed.data), "OK");
});
