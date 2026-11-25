import type { NextRequest } from "next/server";

import { ROLE } from "@/config/constants";
import { getBearerUser, getCurrentUser } from "@/server/auth/session";
import { apiHandler, jsonError } from "@/server/http";
import { renderGoalProgressPdf } from "@/server/pdf/goal-progress-report";
import { can } from "@/server/rbac/access";
import { goalOverview } from "@/features/goals/services/goal-overview.service";
import { logReportAccess } from "@/features/goals/services/report-access.service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/goals/progress-report?kid_id=1&year_id=2[&group_id=3] — a child's
 * year as a PDF, or one assessment of it when `group_id` names one.
 *
 * Every goal, quarter by quarter, for a parent meeting. `year_id` is optional
 * and falls back to the default year. Scope is the overview's: a teacher their
 * rooms, a parent their own child.
 */
export const GET = apiHandler(async (request: NextRequest) => {
  /* Opened as a plain link on the web (cookie), or by the app (token). */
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

  const params = request.nextUrl.searchParams;
  const kidId = Number(params.get("kid_id"));
  if (!Number.isInteger(kidId) || kidId <= 0)
    return jsonError("Choose a student.", 422);
  const yearParam = Number(params.get("year_id"));
  const yearId =
    Number.isInteger(yearParam) && yearParam > 0 ? yearParam : null;

  const groupParam = Number(params.get("group_id"));
  const groupId =
    Number.isInteger(groupParam) && groupParam > 0 ? groupParam : null;

  const overview = await goalOverview(yearId, user, kidId);
  const whole = overview.students[0];
  if (!whole)
    return jsonError(`No goals were given in ${overview.year.name}.`, 404);
  /* One assessment: its own goals and its own figures, the child's name kept. */
  const assessment = groupId
    ? whole.assessments.find((row) => row.id === groupId)
    : null;
  if (groupId && !assessment)
    return jsonError("That assessment is not in this school year.", 404);
  const student = assessment
    ? {
        ...whole,
        goals: assessment.goals,
        quarters: assessment.quarters,
        year: assessment.year,
        mastered: assessment.mastered,
      }
    : whole;

  const pdf = renderGoalProgressPdf({
    assessment: assessment?.title ?? null,
    yearName: overview.year.name,
    quarters: overview.quarters,
    student,
  });
  await logReportAccess(user, "downloaded", [kidId], "Progress report (PDF)", {
    group_id: groupId,
  });
  const filename =
    `${student.name} ${assessment?.title ?? overview.year.name} progress`
      .replace(/[^\w\- ]+/g, "")
      .trim()
      .replace(/\s+/g, "-");
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${filename}.pdf"`,
    },
  });
});
