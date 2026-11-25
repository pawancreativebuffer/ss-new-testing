import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { deleteComment } from "@/features/media/services/media.service";

/** DELETE /api/media/delete-comment/{id} — delete a comment + its replies (legacy `deleteComment`). */
export const DELETE = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAnyApi(request, {
      module: "media",
      needed: "write",
    });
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
    const ok = await deleteComment(commentId, user);
    if (!ok)
      return jsonError(
        "We could not find that comment. It may have been removed.",
        404,
      );
    return jsonOk(null, "Comment deleted successfully.");
  },
);
