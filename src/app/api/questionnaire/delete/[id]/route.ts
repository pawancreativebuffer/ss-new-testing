import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { deleteQuestion } from "@/features/questionnaires/services/questionnaires.service";

/** DELETE /api/questionnaire/delete/{id} — soft-delete a question (legacy `delete`). */
export const DELETE = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAdminApi(request, {
      module: "questionnaire",
      needed: "admin",
    });
    if (auth.response) return auth.response;
    const user = auth.user;

    const { id } = await params;
    const questionId = Number(id);
    if (!Number.isInteger(questionId) || questionId <= 0) {
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        422,
      );
    }
    const ok = await deleteQuestion(questionId, user.id);
    if (!ok)
      return jsonError(
        "We could not find that question. It may have been removed.",
        404,
      );
    return jsonOk({ id: questionId }, "Question deleted successfully.");
  },
);
