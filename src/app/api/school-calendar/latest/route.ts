import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk } from "@/server/http";
import { getActiveCalendar } from "@/features/calendar/services/calendar.service";

export const dynamic = "force-dynamic";

/** GET /api/school-calendar/latest — the active calendar (legacy `getLatestCalendar`). */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, {
    module: ["calendar", "custom_events"],
  });
  if (auth.response) return auth.response;
  const calendar = await getActiveCalendar();
  return jsonOk(calendar, "OK");
});
