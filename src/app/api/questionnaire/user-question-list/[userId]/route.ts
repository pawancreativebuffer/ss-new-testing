import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { getUserQuestionList } from "@/features/questionnaires/services/questionnaires.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/questionnaire/user-question-list/{userId} — questions + this user's selection flags
 * (legacy `getUserQuestionList`).
 */
export const GET = apiHandler(
  async (
    request: Request,
    { params }: { params: Promise<{ userId: string }> },
  ) => {
    const auth = await authorizeAnyApi(request, { module: null });
    if (auth.response) return auth.response;
    const user = auth.user;

    const { userId } = await params;
    const id = Number(userId);
    if (!Number.isInteger(id) || id <= 0)
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        422,
      );

    /* Their own answers, or the office's reading of a family's. */
    const data = await getUserQuestionList(id, user);
    return jsonOk(data, "OK");
  },
);
