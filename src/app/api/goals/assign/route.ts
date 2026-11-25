import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk, validationError } from "@/server/http";
import { assignGoalsSchema } from "@/features/goals/schemas";
import { assignGoals } from "@/features/goals/services/goals.service";

/**
 * POST /api/goals/assign — give one child one or more goals.
 *
 * Each goal carries its own target and due date: the same definition goes to
 * two children with two different dates, which is exactly why the date lives
 * on the assignment and not on the template.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "goal_assessments",
    needed: "admin",
  });
  if (auth.response) return auth.response;

  const parsed = assignGoalsSchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success) return validationError(parsed.error);

  const created = await assignGoals(parsed.data, auth.user);
  return jsonOk(created, "Assessment created successfully.");
});
