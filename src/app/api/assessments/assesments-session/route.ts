import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk } from "@/server/http";
import { listPeriods } from "@/features/assessments/services/assessments.service";

export const dynamic = "force-dynamic";

/** GET /api/assessments/assesments-session — available half-year periods. */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "goal_assessments",
  });
  if (auth.response) return auth.response;

  const sessions = listPeriods().map((p) => ({
    session: p.label,
    value: p.value,
  }));
  return jsonOk(sessions, "OK");
});
