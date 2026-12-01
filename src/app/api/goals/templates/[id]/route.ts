import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import {
  deleteTemplate,
  getTemplate,
} from "@/features/goals/services/goals.service";

export const dynamic = "force-dynamic";

/** GET /api/goals/templates/{id} — one goal definition with its items. */
export const GET = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeSchoolApi(request, {
      module: ["goal_setup", "goal_assessments"],
    });
    if (auth.response) return auth.response;

    const { id } = await params;
    const template = await getTemplate(Number(id));
    if (!template)
      return jsonError(
        "We could not find that goal. It may have been removed.",
        404,
      );
    return jsonOk(template, "OK");
  },
);

/**
 * DELETE /api/goals/templates/{id} — put a goal definition away.
 *
 * Soft: assignments read their items from this template's versions, so a hard
 * delete would leave a child's history with nothing to explain it.
 */
export const DELETE = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeSchoolApi(request, {
      module: "goal_setup",
      needed: "admin",
    });
    if (auth.response) return auth.response;

    const { id } = await params;
    const ok = await deleteTemplate(Number(id), auth.user);
    if (!ok)
      return jsonError(
        "We could not find that goal. It may have been removed.",
        404,
      );
    return jsonOk(null, "Goal removed successfully.");
  },
);
