import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { setTemplateStatus } from "@/features/goals/services/goals.service";

/**
 * POST /api/goals/templates/status/{id} — activate (1) or deactivate (0).
 *
 * Deactivating leaves every assignment alone: children already working on it
 * carry on, it simply stops being offered when a new goal is given out.
 */
export const POST = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeSchoolApi(request, {
      module: "goal_setup",
      needed: "write",
    });
    if (auth.response) return auth.response;

    const { id } = await params;
    const body = (await request.json().catch(() => ({}))) as {
      status?: unknown;
    };
    const status = Number(body.status);
    if (status !== 0 && status !== 1) {
      return jsonError("Choose either active or inactive.", 422);
    }

    const ok = await setTemplateStatus(Number(id), status, auth.user);
    if (!ok)
      return jsonError(
        "We could not find that goal. It may have been removed.",
        404,
      );
    return jsonOk({ id: Number(id) }, "Goal updated successfully.");
  },
);
