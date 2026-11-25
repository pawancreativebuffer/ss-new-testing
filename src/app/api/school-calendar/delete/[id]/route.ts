import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { deleteCalendar } from "@/features/calendar/services/calendar.service";

export const dynamic = "force-dynamic";

/** DELETE /api/school-calendar/delete/:id — remove a calendar. */
export const DELETE = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAdminApi(request, {
      module: "calendar",
      needed: "write",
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

    const ok = await deleteCalendar(calendarId, auth.user.id);
    if (!ok)
      return jsonError(
        "We could not find that calendar. It may have been removed.",
        404,
      );
    return jsonOk({ id: calendarId }, "Calendar deleted");
  },
);
