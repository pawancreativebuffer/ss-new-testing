import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { questionStoreSchema } from "@/features/questionnaires/schemas";
import { createQuestion } from "@/features/questionnaires/services/questionnaires.service";

/*
 * The office writes the questions.
 *
 * These are the questions every family in the school answers at drop-off, so
 * setting them is the school's own act. Legacy left the endpoint open to any
 * account with a token — a parent could have rewritten them.
 */
/** POST /api/questionnaire/store — create a question (legacy `store`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAdminApi(request, {
    module: "questionnaire",
    needed: "admin",
  });
  if (auth.response) return auth.response;
  const user = auth.user;

  const body = await request.json().catch(() => null);
  const parsed = questionStoreSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }
  const id = await createQuestion(parsed.data, user.id);
  return jsonOk({ id }, "Question created successfully.");
});
