/**
 * GET /api/assessments/download/:kidId — student assessment report PDF (legacy
 * `schoolManagement\AssessmentController@generateAssessmentPDF`, web route
 * `school-admin/assessments/generate-assessment-pdf/{kidId}`).
 *
 * Accepts a web session cookie (portal "PDF" button) or a Bearer token (mobile API).
 * The `period` query param ("YYYY-1"/"YYYY-2") scopes the goals; defaults to the
 * current period when omitted.
 */
import { SCHOOL_PORTAL_ROLES, type Role } from "@/config/constants";
import { canReadKid } from "@/server/auth/kid-access";
import { getBearerUser, getCurrentUser } from "@/server/auth/session";
import { apiHandler, jsonError } from "@/server/http";
import { downloadAssessmentPdf } from "@/features/assessments/services/assessments.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler(
  async (
    request: Request,
    { params }: { params: Promise<{ kidId: string }> },
  ) => {
    const user =
      (await getCurrentUser()) ??
      (await getBearerUser(request, { writtenRole: true }));
    if (!user || !SCHOOL_PORTAL_ROLES.includes(user.role as Role)) {
      return jsonError("Your session has expired. Please sign in again.", 401);
    }

    const { kidId } = await params;
    const id = Number(kidId);
    if (!Number.isInteger(id))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    /*
     * Whose report this is, which the role alone does not say.
     *
     * Every sibling endpoint asks `canReadKid` — `student-assesments/[id]`
     * does it a line before the same service call — and this one was gated on
     * the portal role only, so any teacher could download any child's
     * assessment report by its id. `downloadAssessmentPdf` takes no user, so
     * the question has to be asked here.
     */
    if (!(await canReadKid(user, id, "goal_assessments")))
      return jsonError(
        "This student's records are open to their family and their own teachers only.",
        403,
      );

    const period = new URL(request.url).searchParams.get("period") ?? undefined;
    const pdf = await downloadAssessmentPdf(id, period);
    if (!pdf)
      return jsonError(
        "We could not find that student. It may have been removed.",
        404,
      );

    return new Response(pdf as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="Assessments.pdf"',
      },
    });
  },
);
