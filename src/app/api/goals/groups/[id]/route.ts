import { z } from "zod";

import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk, validationError } from "@/server/http";
import {
  deleteGoalGroup,
  getGoalGroup,
  updateGoalGroup,
} from "@/features/goals/services/goals.service";

export const dynamic = "force-dynamic";

const updateSchema = z.object({
  title: z.string().trim().min(1).max(255).optional(),
  status: z.coerce.number().int().min(0).max(2).optional(),
});

async function idOf(context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const value = Number(id);
  return Number.isInteger(value) && value > 0 ? value : null;
}

/** GET /api/goals/groups/{id} — one assessment with its goals. */
export const GET = apiHandler(
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAnyApi(request, { module: "goal_assessments" });
    if (auth.response) return auth.response;
    const user = auth.user;

    const id = await idOf(context);
    if (!id)
      return jsonError(
        "We could not find that assessment. It may have been removed.",
        404,
      );

    const group = await getGoalGroup(id, user);
    if (!group)
      return jsonError(
        "We could not find that assessment. It may have been removed.",
        404,
      );
    return jsonOk(group, "OK");
  },
);

/** POST /api/goals/groups/{id} — rename it, or stop it. */
export const POST = apiHandler(
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAnyApi(request, {
      module: "goal_assessments",
      needed: "write",
    });
    if (auth.response) return auth.response;
    const user = auth.user;

    const id = await idOf(context);
    if (!id)
      return jsonError(
        "We could not find that assessment. It may have been removed.",
        404,
      );

    const parsed = updateSchema.safeParse(
      await request.json().catch(() => ({})),
    );
    if (!parsed.success) return validationError(parsed.error);

    const done = await updateGoalGroup(id, parsed.data, user);
    if (!done)
      return jsonError(
        "We could not find that assessment. It may have been removed.",
        404,
      );
    return jsonOk({ id }, "Assessment updated successfully.");
  },
);

/** DELETE /api/goals/groups/{id} — remove it and every goal under it. */
export const DELETE = apiHandler(
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAnyApi(request, {
      module: "goal_assessments",
      needed: "admin",
    });
    if (auth.response) return auth.response;
    const user = auth.user;

    const id = await idOf(context);
    if (!id)
      return jsonError(
        "We could not find that assessment. It may have been removed.",
        404,
      );

    const done = await deleteGoalGroup(id, user);
    if (!done)
      return jsonError(
        "We could not find that assessment. It may have been removed.",
        404,
      );
    return jsonOk({ id }, "Assessment removed successfully.");
  },
);
