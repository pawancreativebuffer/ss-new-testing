import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { canReadKid } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { studentAssessmentQuerySchema } from "@/features/assessments/schemas";
import { getStudentAssessment } from "@/features/assessments/services/assessments.service";

export const dynamic = "force-dynamic";

/** POST /api/assessments/student-assesments/:id — a kid's goals + trials for the period. */
export const POST = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeSchoolApi(request, {
      module: "goal_assessments",
    });
    if (auth.response) return auth.response;

    const { id } = await params;
    const parsed = studentAssessmentQuerySchema.safeParse(
      await request.json().catch(() => ({})),
    );
    if (!parsed.success)
      return jsonError("Please check the details and try again.", 422);

    /* A teacher's reach is the children on their own roster; the office's is
       the whole school. */
    if (!(await canReadKid(auth.user, Number(id), "goal_assessments")))
      return jsonError(
        "This student's records are open to their family and their own teachers only.",
        403,
      );

    const result = await getStudentAssessment(Number(id), parsed.data);
    if (!result)
      return jsonError(
        "We could not find that student. It may have been removed.",
        404,
      );
    return jsonOk(result, "OK");
  },
);
