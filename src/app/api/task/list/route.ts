import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { taskListQuerySchema } from "@/features/assessments/schemas";
import { listTasks } from "@/features/assessments/services/tasks.service";

export const dynamic = "force-dynamic";

/** POST /api/task/list — paginated Goals/Tasks (role-scoped, mirrors legacy `list`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "goal_setup" });
  if (auth.response) return auth.response;

  const parsed = taskListQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  return jsonOk(await listTasks(parsed.data, auth.user), "OK");
});
