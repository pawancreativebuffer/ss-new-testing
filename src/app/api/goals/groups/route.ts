import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk, validationError } from "@/server/http";
import { studentGoalListSchema } from "@/features/goals/schemas";
import { listGoalGroups } from "@/features/goals/services/goals.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/goals/groups — the assessments, one row per packet.
 *
 * A packet is the goals a child was given together, so this is what a school's
 * list shows; the goals inside it are read by opening one. Scope is the
 * server's decision, as everywhere in this module: a parent sees their own
 * children, a teacher their rooms, the office everybody.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, { module: "goal_assessments" });
  if (auth.response) return auth.response;
  const user = auth.user;

  const parsed = studentGoalListSchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success) return validationError(parsed.error);

  return jsonOk(await listGoalGroups(parsed.data, user), "OK");
});
