import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk, validationError } from "@/server/http";
import { goalTemplateSchema } from "@/features/goals/schemas";
import { createTemplate } from "@/features/goals/services/goals.service";

/** POST /api/goals/templates/store — create a reusable goal. Office only. */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "goal_setup",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const parsed = goalTemplateSchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success) return validationError(parsed.error);

  const id = await createTemplate(parsed.data, auth.user);
  return jsonOk({ id }, "Goal created successfully.");
});
