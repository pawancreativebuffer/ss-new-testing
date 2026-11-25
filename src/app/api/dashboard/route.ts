import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk } from "@/server/http";
import { getDashboardData } from "@/features/dashboard/services/dashboard.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/dashboard — the school portal home aggregate for the mobile app.
 *
 * Returns exactly what the web dashboard renders (`getDashboardData`), so both surfaces
 * stay in step: metric counts, today's attendance, the month's attendance series, the
 * pending approval queue, academic progress, recent incidents and upcoming events.
 *
 * The viewer is passed explicitly because `getDashboardData` otherwise reads the web
 * session cookie, which a Bearer-authenticated mobile request does not carry. Role scoping
 * is unchanged: a plain Teacher gets their room-scoped kids, Admin / School Admin the
 * whole school.
 */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "dashboard" });
  if (auth.response) return auth.response;

  return jsonOk(await getDashboardData(auth.user), "OK");
});
