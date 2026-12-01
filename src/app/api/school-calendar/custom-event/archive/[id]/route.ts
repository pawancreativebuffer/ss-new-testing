import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { archiveCustomEvent } from "@/features/calendar/services/calendar.service";

export const dynamic = "force-dynamic";

/**
 * DELETE /api/school-calendar/custom-event/archive/:id — delete an event type.
 *
 * The sibling `delete/:id` deactivates: the type leaves the legend and waits in
 * the Inactive tab. This one is the step after — the type leaves the app
 * entirely, that tab included — and it only accepts a type already sitting
 * there, 409 otherwise. The row itself is kept, because past calendars are
 * marked with its slug.
 */
export const DELETE = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAdminApi(request, {
      module: "custom_events",
      needed: "admin",
    });
    if (auth.response) return auth.response;

    const { id } = await params;
    const eventId = Number(id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        422,
      );
    }

    const result = await archiveCustomEvent(eventId, auth.user.id);
    if (result === "not-found")
      return jsonError(
        "We could not find that event. It may have been removed.",
        404,
      );
    if (result === "still-active") {
      return jsonError("Deactivate the event before deleting it.", 409);
    }
    return jsonOk({ id: eventId }, "Event deleted");
  },
);
