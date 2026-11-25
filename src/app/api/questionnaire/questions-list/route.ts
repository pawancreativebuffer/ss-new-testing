import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk } from "@/server/http";
import { listQuestions } from "@/features/questionnaires/services/questionnaires.service";

export const dynamic = "force-dynamic";

/** GET /api/questionnaire/questions-list — all questions with options (legacy `getQuestionslist`). */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, { module: "questionnaire" });
  if (auth.response) return auth.response;
  const questions = await listQuestions();
  return jsonOk(questions, "OK");
});
