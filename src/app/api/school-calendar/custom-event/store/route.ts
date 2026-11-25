import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { customEventStoreSchema } from "@/features/calendar/schemas";
import { createCustomEvent } from "@/features/calendar/services/calendar.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/school-calendar/custom-event/store — add an event type.
 *
 * Only a label and a colour. The `type` key the calendar stores against a date
 * is derived from the label server-side, so the two can never disagree.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAdminApi(request, {
    module: "custom_events",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const parsed = customEventStoreSchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const id = await createCustomEvent(parsed.data, auth.user.id);
  return jsonOk({ id }, "Event created", 201);
});
