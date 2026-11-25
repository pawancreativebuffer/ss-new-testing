import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { calendarUpdateSchema } from "@/features/calendar/schemas";
import { updateCalendar } from "@/features/calendar/services/calendar.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/school-calendar/update — save a calendar, id in the body.
 *
 * `special_days` replaces the stored set, so a payload that omits a date
 * removes it. The app sends the whole set back for that reason.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAdminApi(request, {
    module: "calendar",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const parsed = calendarUpdateSchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const ok = await updateCalendar(parsed.data, auth.user.id);
  if (!ok)
    return jsonError(
      "We could not find that calendar. It may have been removed.",
      404,
    );
  return jsonOk({ id: parsed.data.id }, "Calendar updated");
});
