import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { toggleCommentLike } from "@/features/media/services/media.service";

/**
 * GET /api/media/comment-like/{id}/{status} — like (1) or unlike (0) a comment.
 *
 * The legacy shape (`MediaController@postCommentlike`), and the one the app
 * uses: told what to do rather than toggling, so two quick taps cannot land
 * the heart in the state nobody asked for. The answer carries the count back.
 */
export const GET = apiHandler(
  async (
    request: Request,
    { params }: { params: Promise<{ id: string; status: string }> },
  ) => {
    const auth = await authorizeAnyApi(request, {
      module: "media",
      needed: "write",
    });
    if (auth.response) return auth.response;
    const user = auth.user;

    const { id, status } = await params;
    const commentId = Number(id);
    if (!Number.isInteger(commentId) || commentId <= 0) {
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        422,
      );
    }
    if (status !== "0" && status !== "1") {
      return jsonError(
        "We could not read that status. Please go back and try again.",
        422,
      );
    }

    const result = await toggleCommentLike(commentId, user, status === "1");
    if (!result)
      return jsonError(
        "We could not find that comment. It may have been removed.",
        404,
      );
    return jsonOk(result, "Comment like updated successfully.");
  },
);
