import { z } from "zod";

import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { canReadKid } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { getTrials } from "@/features/assessments/services/assessments.service";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  id: z.coerce.number().int().positive(),
  kidAssessmentId: z.coerce.number().int().positive(),
});

/** POST /api/assessments/get-kids-assesments-trials — trials for a kid + assessment. */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "goal_assessments",
  });
  if (auth.response) return auth.response;

  const parsed = querySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  /* `id` is the child; a teacher reads the trials of their own roster only. */
  if (!(await canReadKid(auth.user, parsed.data.id, "goal_assessments")))
    return jsonError(
      "This student's records are open to their family and their own teachers only.",
      403,
    );

  const trials = await getTrials(parsed.data.id, parsed.data.kidAssessmentId);
  return jsonOk(trials, "OK");
});
