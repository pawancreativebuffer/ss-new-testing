import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import * as repo from "@/server/repositories/goals.repository";

export const dynamic = "force-dynamic";

/**
 * DELETE /api/goals/years/{id} — put a year away.
 *
 * The row is kept, so reports written in that year still name its quarters.
 * The year being taught now cannot be put away: something has to be the year
 * new work is read in.
 */
export const DELETE = apiHandler(
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAdminApi(request, {
      module: "goal_setup",
      needed: "admin",
    });
    if (auth.response) return auth.response;

    const { id } = await context.params;
    const yearId = Number(id);
    if (!Number.isInteger(yearId) || yearId <= 0) {
      return jsonError(
        "We could not find that school year. It may have been removed.",
        404,
      );
    }

    const done = await repo.retireYear(yearId);
    if (!done) {
      return jsonError(
        "The year being taught now cannot be removed. Make another year the default first.",
        422,
      );
    }
    return jsonOk({ id: yearId }, "School year removed.");
  },
);
