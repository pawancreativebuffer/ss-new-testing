import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { listComments } from "@/features/media/services/media.service";

export const dynamic = "force-dynamic";

/** GET /api/media/comment-list/{postId} — comments for a post (legacy `commentList`). */
export const GET = apiHandler(
  async (
    request: Request,
    { params }: { params: Promise<{ postId: string }> },
  ) => {
    const auth = await authorizeAnyApi(request, { module: "media" });
    if (auth.response) return auth.response;
    const user = auth.user;

    const { postId } = await params;
    const id = Number(postId);
    if (!Number.isInteger(id) || id <= 0)
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        422,
      );

    const data = await listComments(id, user);
    return jsonOk(data, "OK");
  },
);
