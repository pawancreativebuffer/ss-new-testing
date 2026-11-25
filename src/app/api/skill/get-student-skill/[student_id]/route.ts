import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { canReadKid } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { skillListQuerySchema } from "@/features/assessments/schemas";
import { listTypesForStudent } from "@/features/assessments/services/skills.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/skill/get-student-skill/:student_id — Types assigned to one student, each
 * with its goals + creating teacher (legacy `SkillController@getTypeAsPerStudent`).
 */
export const POST = apiHandler(
  async (
    request: Request,
    { params }: { params: Promise<{ student_id: string }> },
  ) => {
    const auth = await authorizeSchoolApi(request, {
      module: "goal_assessments",
    });
    if (auth.response) return auth.response;

    const { student_id } = await params;
    const studentId = Number(student_id);
    if (!Number.isInteger(studentId))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    /* A teacher's reach is the children on their own roster; the office's is the
     whole school — the same rule every other endpoint about a child applies. */
    if (!(await canReadKid(auth.user, studentId, "goal_assessments")))
      return jsonError(
        "This student's records are open to their family and their own teachers only.",
        403,
      );

    const parsed = skillListQuerySchema.safeParse(
      await request.json().catch(() => ({})),
    );
    if (!parsed.success)
      return jsonError("Please check the details and try again.", 422);

    return jsonOk(await listTypesForStudent(studentId, parsed.data), "OK");
  },
);
