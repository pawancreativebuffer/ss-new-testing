import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { toggleCommentLike } from "@/features/media/services/media.service";

/** GET /api/media/comment-like/{id} — toggle a like on a comment (legacy `postCommentLike`). */
export const GET = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAnyApi(request, { module: "media" });
    if (auth.response) return auth.response;
    const user = auth.user;

    const { id } = await params;
    const commentId = Number(id);
    if (!Number.isInteger(commentId) || commentId <= 0) {
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        422,
      );
    }
    const result = await toggleCommentLike(commentId, user);
    if (!result)
      return jsonError(
        "We could not find that comment. It may have been removed.",
        404,
      );
    // The state as it now stands, so the phone shows the truth rather than its
    // own arithmetic when several taps are in the air.
    return jsonOk(result, "Comment like updated successfully.");
  },
);
