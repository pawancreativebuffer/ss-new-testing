import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk } from "@/server/http";
import * as repo from "@/server/repositories/goals.repository";

export const dynamic = "force-dynamic";

/**
 * GET /api/goals/quarters — the quarters of the year being taught now.
 *
 * The default year's, unless `year` names another. Writing a year down is done
 * through `/api/goals/years`, which keeps each year's dates its own so a report
 * written last year is still read through last year's calendar.
 */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, {
    module: ["goal_week", "goal_assessments", "goal_setup"],
  });
  if (auth.response) return auth.response;

  const asked = new URL(request.url).searchParams.get("year");
  const yearId = asked ? Number(asked) : (await repo.defaultYear())?.id;

  const rows = await repo.quarters(yearId ? Number(yearId) : null);
  return jsonOk(
    rows.map((row) => ({
      id: Number(row.id),
      name: row.name,
      start_date: row.start_date.toISOString().slice(0, 10),
      end_date: row.end_date.toISOString().slice(0, 10),
    })),
    "OK",
  );
});
