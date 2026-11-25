import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { dailyActivityQuerySchema } from "@/features/daily-activity/schemas";
import { listApprovedMedia } from "@/features/daily-activity/services/daily-activity.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/daily-activity/approved-media — students whose approved media fall in the window.
 *
 * Date-scoped, unlike the pending queues: what has been approved is the record
 * of a day. The filters travel in the body, like the other lists here, and
 * scoping is the server's — `kidScopeForUser` narrows a teacher to their rooms.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "daily_activity" });
  if (auth.response) return auth.response;

  const parsed = dailyActivityQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  return jsonOk(await listApprovedMedia(parsed.data, auth.user), "OK");
});
