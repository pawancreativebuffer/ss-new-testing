import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { deletePost } from "@/features/media/services/media.service";

/** DELETE /api/media/delete-post/{id} — delete a post + media + comments (legacy `deletePost`). */
export const DELETE = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAnyApi(request, {
      module: "media",
      needed: "admin",
    });
    if (auth.response) return auth.response;
    const user = auth.user;

    const { id } = await params;
    const postId = Number(id);
    if (!Number.isInteger(postId) || postId <= 0) {
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        422,
      );
    }
    const ok = await deletePost(postId, user);
    if (!ok)
      return jsonError(
        "We could not find that post. It may have been removed.",
        404,
      );
    return jsonOk(null, "Post deleted successfully.");
  },
);
