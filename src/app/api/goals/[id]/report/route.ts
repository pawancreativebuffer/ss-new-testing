import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { buildGoalReport } from "@/features/goals/services/goal-report.service";
import { logReportAccess } from "@/features/goals/services/report-access.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/goals/{id}/report — the school's own report for one goal.
 *
 * Quarter by quarter, a row per day, a column per item, with the AVERAGE and
 * the PROMPT LEVEL under each column — the workbook the school already keeps,
 * built from what the app recorded.
 */
export const GET = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAnyApi(request, { module: "goal_assessments" });
    if (auth.response) return auth.response;
    const user = auth.user;

    const { id } = await params;
    const report = await buildGoalReport(Number(id), user);
    if (!report)
      return jsonError(
        "We could not find that goal. It may have been removed.",
        404,
      );
    await logReportAccess(user, "viewed", [report.kid_id], "Goal report", {
      student_goal_ids: [report.student_goal_id],
    });
    return jsonOk(report, "OK");
  },
);
