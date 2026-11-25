import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { updateUserAnswersSchema } from "@/features/questionnaires/schemas";
import { updateUserAnswers } from "@/features/questionnaires/services/questionnaires.service";

/**
 * POST /api/questionnaire/update-user-questions — replace a user's answers
 * (legacy `updateUserQuestions`).
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, { module: null });
  if (auth.response) return auth.response;
  const user = auth.user;

  const body = await request.json().catch(() => null);
  const parsed = updateUserAnswersSchema.safeParse(body);
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  await updateUserAnswers(parsed.data, user);
  return jsonOk(null, "Questions updated successfully!");
});
