import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { dailyActivityQuerySchema } from "@/features/daily-activity/schemas";
import { listPendingMedia } from "@/features/daily-activity/services/daily-activity.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/daily-activity/pending-media — students with media waiting for
 * approval.
 *
 * An all-time backlog: something pending from weeks ago still needs review, so
 * the date/session filter is deliberately not applied (only the student one).
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "daily_activity" });
  if (auth.response) return auth.response;

  const parsed = dailyActivityQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  return jsonOk(await listPendingMedia(parsed.data, auth.user), "OK");
});
