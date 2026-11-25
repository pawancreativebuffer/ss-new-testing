import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { questionUpdateSchema } from "@/features/questionnaires/schemas";
import { updateQuestion } from "@/features/questionnaires/services/questionnaires.service";

/*
 * The office writes the questions.
 *
 * These are the questions every family in the school answers at drop-off, so
 * setting them is the school's own act. Legacy left the endpoint open to any
 * account with a token — a parent could have rewritten them.
 */
/** POST /api/questionnaire/update — edit a question (legacy `update`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAdminApi(request, {
    module: "questionnaire",
    needed: "admin",
  });
  if (auth.response) return auth.response;
  const user = auth.user;

  const body = await request.json().catch(() => null);
  const parsed = questionUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }
  const ok = await updateQuestion(parsed.data, user.id);
  if (!ok)
    return jsonError(
      "We could not find that question. It may have been removed.",
      404,
    );
  return jsonOk({ id: parsed.data.id }, "Question updated successfully.");
});
