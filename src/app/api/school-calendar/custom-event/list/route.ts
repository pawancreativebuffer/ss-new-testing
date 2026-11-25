import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { customEventListQuerySchema } from "@/features/calendar/schemas";
import { listCustomEventsPage } from "@/features/calendar/services/calendar.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/school-calendar/custom-event/list — the school's own event types.
 *
 * `view` is the two tabs: active ones appear in the calendar's legend, inactive
 * ones are kept so past calendars still explain themselves.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "custom_events" });
  if (auth.response) return auth.response;

  const parsed = customEventListQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const result = await listCustomEventsPage(parsed.data);
  return jsonOk(result, "OK");
});
