import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { restoreCustomEvent } from "@/features/calendar/services/calendar.service";

export const dynamic = "force-dynamic";

/** POST /api/school-calendar/custom-event/restore/:id — put an event type back in use. */
export const POST = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAdminApi(request, {
      module: "custom_events",
      needed: "write",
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

    const ok = await restoreCustomEvent(eventId, auth.user.id);
    if (!ok)
      return jsonError(
        "We could not find that event. It may have been removed.",
        404,
      );
    return jsonOk({ id: eventId }, "Event restored");
  },
);
