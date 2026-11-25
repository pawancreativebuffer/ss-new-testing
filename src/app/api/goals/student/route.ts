import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk, validationError } from "@/server/http";
import { studentGoalListSchema } from "@/features/goals/schemas";
import { listStudentGoals } from "@/features/goals/services/goals.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/goals/student — the goals a child is working on, with progress.
 *
 * Open to parents too: this is the one part of the module a family reads. How
 * far it reaches is the server's decision — a parent sees their own children, a
 * teacher the children in their rooms, the office everybody.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, {
    module: ["goal_assessments", "goal_week"],
  });
  if (auth.response) return auth.response;
  const user = auth.user;

  const parsed = studentGoalListSchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success) return validationError(parsed.error);

  return jsonOk(await listStudentGoals(parsed.data, user), "OK");
});
