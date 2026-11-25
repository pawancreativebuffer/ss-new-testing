import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { dailyActivityQuerySchema } from "@/features/daily-activity/schemas";
import { listPendingNotes } from "@/features/daily-activity/services/daily-activity.service";

export const dynamic = "force-dynamic";

/** POST /api/daily-activity/pending-notes — students with notes waiting for approval (all-time backlog). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "daily_activity" });
  if (auth.response) return auth.response;

  const parsed = dailyActivityQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  return jsonOk(await listPendingNotes(parsed.data, auth.user), "OK");
});
