import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk } from "@/server/http";
import { listLegend } from "@/features/calendar/services/calendar.service";

export const dynamic = "force-dynamic";

/** GET /api/school-calendar/legend — the custom-event legend (legacy `getLegend`). */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, {
    module: ["calendar", "custom_events"],
  });
  if (auth.response) return auth.response;
  const legend = await listLegend();
  return jsonOk(legend, "OK");
});
