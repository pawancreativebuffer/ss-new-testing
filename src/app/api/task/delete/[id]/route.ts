import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { deleteTask } from "@/features/assessments/services/tasks.service";

export const dynamic = "force-dynamic";

/** DELETE /api/task/delete/:id — soft-delete a Goal/Task. */
export const DELETE = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeSchoolApi(request, {
      module: "goal_setup",
      needed: "admin",
    });
    if (auth.response) return auth.response;

    const { id } = await params;
    const ok = await deleteTask(Number(id), auth.user.id);
    if (!ok)
      return jsonError(
        "We could not find that goal. It may have been removed.",
        404,
      );
    return jsonOk({ id: Number(id) }, "Task deleted successfully.");
  },
);
