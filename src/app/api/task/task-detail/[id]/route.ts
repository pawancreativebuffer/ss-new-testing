import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import {
  getGoalDetailRows,
  getTask,
} from "@/features/assessments/services/tasks.service";

export const dynamic = "force-dynamic";

/** GET /api/task/task-detail/:id — goal with its students' assessment rows. */
export const GET = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeSchoolApi(request, { module: "goal_setup" });
    if (auth.response) return auth.response;

    const { id } = await params;
    const taskId = Number(id);
    const task = await getTask(taskId);
    if (!task)
      return jsonError(
        "We could not find that goal. It may have been removed.",
        404,
      );
    const rows = await getGoalDetailRows(taskId);
    return jsonOk({ ...task, students: rows }, "OK");
  },
);
