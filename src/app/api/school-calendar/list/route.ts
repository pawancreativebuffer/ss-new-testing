import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { calendarListQuerySchema } from "@/features/calendar/schemas";
import { listCalendars } from "@/features/calendar/services/calendar.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/school-calendar/list — every calendar, newest first.
 *
 * `latest` answers "which one is in use"; this answers "which ones exist", so
 * an app can offer a different session without guessing its id.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "calendar" });
  if (auth.response) return auth.response;

  const parsed = calendarListQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  return jsonOk(await listCalendars(parsed.data, false), "OK");
});
