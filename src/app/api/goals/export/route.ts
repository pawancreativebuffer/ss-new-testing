import type { NextRequest } from "next/server";

import { ROLE } from "@/config/constants";
import { getBearerUser, getCurrentUser } from "@/server/auth/session";
import { apiHandler, jsonError } from "@/server/http";
import { can } from "@/server/rbac/access";
import { kidIdsForGoals } from "@/server/repositories/goals.repository";
import { exportGoalReports } from "@/features/goals/services/goal-report.service";
import { logReportAccess } from "@/features/goals/services/report-access.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/goals/export?ids=1,2,3 — the report as a workbook.
 *
 * One sheet per goal, laid out the way the school's own spreadsheet is, so the
 * file that comes out of the app can be read by anybody who has used the file
 * that went in. Scope is checked per goal, so a parent can only ever export
 * their own child's.
 */
export const GET = apiHandler(async (request: NextRequest) => {
  /* The web opens this as a plain link, carrying its session cookie and no
     token; the app sends a token. Either is a signed-in person. */
  const user =
    (await getCurrentUser()) ??
    (await getBearerUser(request, { writtenRole: true }));
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);
  /* A written role reads these with Read on the screen they come from. */
  if (
    user.role === ROLE.CUSTOM &&
    !(await can(user, "goal_assessments", "read"))
  )
    return jsonError(
      "Your role does not allow this. Ask the office if you need it.",
      403,
    );

  const ids = (request.nextUrl.searchParams.get("ids") ?? "")
    .split(",")
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0);

  if (ids.length === 0) return jsonError("Choose at least one goal.", 422);

  const { filename, buffer } = await exportGoalReports(ids, user);
  // Written once the file exists — a refused export took nothing away.
  await logReportAccess(
    user,
    "downloaded",
    await kidIdsForGoals(ids),
    "Goal report (Excel)",
    { student_goal_ids: ids },
  );
  return new Response(new Uint8Array(buffer), {
    headers: {
      "content-type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${filename}"`,
    },
  });
});
