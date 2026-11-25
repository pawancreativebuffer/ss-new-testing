import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { canReadKid } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { multipleTrialsSchema } from "@/features/assessments/schemas";
import { getMultipleKidsTrials } from "@/features/assessments/services/assessments.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/assessments/get-multiple-kids-assesments-trials — bulk trials for several
 * kids on one task (legacy `AssessmentController@getMultipleKidsAssesmentsTrials`).
 * Body: `{ taskId, kidids: number[] }`.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "goal_assessments",
  });
  if (auth.response) return auth.response;

  const parsed = multipleTrialsSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  /*
   * Several children in one call, so the list is narrowed rather than refused:
   * a teacher is answered for the ones on their own roster and simply not told
   * about the rest. The office asks for anyone.
   */
  const allowed: number[] = [];
  for (const kidId of parsed.data.kidids) {
    if (await canReadKid(auth.user, kidId, "goal_assessments"))
      allowed.push(kidId);
  }
  if (allowed.length === 0)
    return jsonError(
      "This student's records are open to their family and their own teachers only.",
      403,
    );

  const data = await getMultipleKidsTrials(parsed.data.taskId, allowed);
  if (!data)
    return jsonError(
      "We could not find that goal. It may have been removed.",
      404,
    );

  return jsonOk(data, "OK");
});
