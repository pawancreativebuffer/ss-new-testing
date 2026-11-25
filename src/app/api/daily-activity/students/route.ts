import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk } from "@/server/http";
import { studentOptions } from "@/features/notes/services/notes.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/daily-activity/students — the students the filter can be narrowed to.
 *
 * `value` is a `kids.user_id`, because that is what the activity lists filter on
 * (`note_attendee_user_id` / `posts.user_id`) — not a kid id. A teacher gets
 * only the students in their own rooms.
 */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "daily_activity" });
  if (auth.response) return auth.response;

  return jsonOk(await studentOptions(auth.user), "OK");
});
