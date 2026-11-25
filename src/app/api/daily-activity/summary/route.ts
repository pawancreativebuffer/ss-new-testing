import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { dailyActivityQuerySchema } from "@/features/daily-activity/schemas";
import { listActivitySummary } from "@/features/daily-activity/services/daily-activity.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/daily-activity/summary — each student's media and note counts in the
 * window (the dashboard's "Activity Summary" tab).
 *
 * The filters travel in the body, like the other list endpoints here. Scoping is
 * the server's: `kidScopeForUser` narrows a teacher to their own rooms.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "daily_activity" });
  if (auth.response) return auth.response;

  const parsed = dailyActivityQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  return jsonOk(await listActivitySummary(parsed.data, auth.user), "OK");
});
