import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { calendarStatusSchema } from "@/features/calendar/schemas";
import { setCalendarStatus } from "@/features/calendar/services/calendar.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/school-calendar/status — make a calendar active or inactive
 * (legacy `active-deactive`).
 *
 * Only one calendar is in use at a time, and `latest` reads whichever that is.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAdminApi(request, {
    module: "calendar",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const parsed = calendarStatusSchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const ok = await setCalendarStatus(
    parsed.data.id,
    parsed.data.status,
    auth.user.id,
  );
  if (!ok)
    return jsonError(
      "We could not find that calendar. It may have been removed.",
      404,
    );
  return jsonOk({ id: parsed.data.id }, "Calendar updated");
});
