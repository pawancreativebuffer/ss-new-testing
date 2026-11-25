import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { togglePostLike } from "@/features/media/services/media.service";

/**
 * GET /api/media/like/{id}/{status} — like (1) or unlike (0) a post.
 *
 * The legacy route (`MediaController@like`) the app has always called. The
 * service and the dashboard action were here already; the door for a phone was
 * not, so the wall could show a heart it had no way to fill. Idempotent: liking
 * twice leaves one like.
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
    const postId = Number(id);
    if (!Number.isInteger(postId) || postId <= 0) {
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

    const result = await togglePostLike(postId, status === "1", user);
    if (!result)
      return jsonError(
        "We could not find that post. It may have been removed.",
        404,
      );
    const verb = status === "1" ? "liked" : "unliked";
    // The state as it now stands, so a phone that tapped four times fast can
    // settle on the truth instead of on its own arithmetic.
    return jsonOk(result, `Post has been ${verb} successfully.`);
  },
);
