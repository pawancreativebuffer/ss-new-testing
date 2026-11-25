import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { taskFormSchema } from "@/features/assessments/schemas";
import { createTask } from "@/features/assessments/services/tasks.service";

export const dynamic = "force-dynamic";

/** POST /api/task/create — create a Goal/Task and attach kids. */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "goal_setup",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const parsed = taskFormSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const id = await createTask(parsed.data, auth.user);
  return jsonOk({ id }, "Task added successfully.", 201);
});
