import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { storeAnswersSchema } from "@/features/questionnaires/schemas";
import { storeAnswers } from "@/features/questionnaires/services/questionnaires.service";

/**
 * POST /api/questionnaire/store-questionnaire-ans — save the authenticated user's answers
 * (legacy `storeQuestionnaireAns`).
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, { module: null });
  if (auth.response) return auth.response;
  const user = auth.user;

  const body = await request.json().catch(() => null);
  const parsed = storeAnswersSchema.safeParse(body);
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  await storeAnswers(parsed.data, user.id);
  return jsonOk(null, "Questionnaires saved successfully");
});
