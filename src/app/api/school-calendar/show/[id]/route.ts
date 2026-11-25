import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { getCalendar } from "@/features/calendar/services/calendar.service";

export const dynamic = "force-dynamic";

/** GET /api/school-calendar/show/{id} — a calendar by id (legacy `show`). */
export const GET = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAnyApi(request, {
      module: ["calendar", "custom_events"],
    });
    if (auth.response) return auth.response;

    const { id } = await params;
    const calendarId = Number(id);
    if (!Number.isInteger(calendarId) || calendarId <= 0) {
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        422,
      );
    }
    const calendar = await getCalendar(calendarId);
    if (!calendar)
      return jsonError(
        "We could not find that calendar. It may have been removed.",
        404,
      );
    return jsonOk(calendar, "OK");
  },
);
