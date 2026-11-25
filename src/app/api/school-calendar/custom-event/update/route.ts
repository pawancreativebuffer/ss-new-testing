import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { customEventUpdateSchema } from "@/features/calendar/schemas";
import { updateCustomEvent } from "@/features/calendar/services/calendar.service";

export const dynamic = "force-dynamic";

/** POST /api/school-calendar/custom-event/update — rename or recolour, id in the body. */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAdminApi(request, {
    module: "custom_events",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const parsed = customEventUpdateSchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const ok = await updateCustomEvent(parsed.data, auth.user.id);
  if (!ok)
    return jsonError(
      "We could not find that event. It may have been removed.",
      404,
    );
  return jsonOk({ id: parsed.data.id }, "Event updated");
});
