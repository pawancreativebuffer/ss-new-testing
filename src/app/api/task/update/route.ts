import { z } from "zod";

import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { taskFormSchema } from "@/features/assessments/schemas";
import { updateTask } from "@/features/assessments/services/tasks.service";

export const dynamic = "force-dynamic";

const bodySchema = taskFormSchema.extend({
  id: z.coerce.number().int().positive(),
});

/** POST /api/task/update — update a Goal/Task and sync its kids. */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "goal_setup",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const { id, ...data } = parsed.data;
  const ok = await updateTask(id, data, auth.user);
  if (!ok)
    return jsonError(
      "We could not find that goal. It may have been removed.",
      404,
    );
  return jsonOk({ id }, "Task updated successfully.");
});
