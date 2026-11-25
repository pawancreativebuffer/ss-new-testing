import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { canReadKid } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { updateSummarySchema } from "@/features/assessments/schemas";
import { updateSummary } from "@/features/assessments/services/assessments.service";

export const dynamic = "force-dynamic";

/** POST /api/assessments/update-summary — update a kid's assessment summary. */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "goal_assessments",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const parsed = updateSummarySchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  /* A teacher's reach is the children on their own roster; the office's is the
     whole school — the same rule every other endpoint about a child applies. */
  if (!(await canReadKid(auth.user, parsed.data.id, "goal_assessments")))
    return jsonError(
      "This student's records are open to their family and their own teachers only.",
      403,
    );

  const ok = await updateSummary(parsed.data, auth.user.id);
  if (!ok)
    return jsonError(
      "We could not find that student. It may have been removed.",
      404,
    );
  return jsonOk({ id: parsed.data.id }, "Summary updated successfully.");
});
