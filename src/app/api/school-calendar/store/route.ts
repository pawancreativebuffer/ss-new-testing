import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { calendarFormSchema } from "@/features/calendar/schemas";
import { createCalendar } from "@/features/calendar/services/calendar.service";

export const dynamic = "force-dynamic";

/** POST /api/school-calendar/store — create a calendar. Returns the new id. */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAdminApi(request, {
    module: "calendar",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const parsed = calendarFormSchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const id = await createCalendar(parsed.data, auth.user.id);
  return jsonOk({ id }, "Calendar created", 201);
});
