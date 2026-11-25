import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk, validationError } from "@/server/http";
import { updateStudentGoalSchema } from "@/features/goals/schemas";
import {
  deleteStudentGoal,
  getStudentGoal,
  updateStudentGoal,
} from "@/features/goals/services/goals.service";

export const dynamic = "force-dynamic";

/** GET /api/goals/{id} — one child's goal: statement, items, progress. */
export const GET = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAnyApi(request, { module: "goal_assessments" });
    if (auth.response) return auth.response;
    const user = auth.user;

    const { id } = await params;
    const goal = await getStudentGoal(Number(id), user);
    if (!goal)
      return jsonError(
        "We could not find that goal. It may have been removed.",
        404,
      );
    return jsonOk(goal, "OK");
  },
);

/** POST /api/goals/{id} — change the target, the due date, or stop it. */
export const POST = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAnyApi(request, {
      module: "goal_assessments",
      needed: "admin",
    });
    if (auth.response) return auth.response;
    const user = auth.user;

    const { id } = await params;
    const parsed = updateStudentGoalSchema.safeParse(
      await request.json().catch(() => ({})),
    );
    if (!parsed.success) return validationError(parsed.error);

    const ok = await updateStudentGoal(Number(id), parsed.data, user);
    if (!ok)
      return jsonError(
        "We could not find that goal. It may have been removed.",
        404,
      );
    return jsonOk({ id: Number(id) }, "Goal updated successfully.");
  },
);

/** DELETE /api/goals/{id} — take a goal off a child. Office only. */
export const DELETE = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAnyApi(request, {
      module: "goal_assessments",
      needed: "admin",
    });
    if (auth.response) return auth.response;
    const user = auth.user;

    const { id } = await params;
    const ok = await deleteStudentGoal(Number(id), user);
    if (!ok)
      return jsonError(
        "We could not find that goal. It may have been removed.",
        404,
      );
    return jsonOk(null, "Goal removed successfully.");
  },
);
