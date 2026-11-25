import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { toggleLike } from "@/features/notes/services/notes.service";

/**
 * GET /api/note/like/{id}/{status} — toggle a like (legacy `noteLike`): status 1 = like,
 * 0 = unlike. Idempotent.
 */
export const GET = apiHandler(
  async (
    request: Request,
    { params }: { params: Promise<{ id: string; status: string }> },
  ) => {
    const auth = await authorizeAnyApi(request, {
      module: "notes",
      needed: "write",
    });
    if (auth.response) return auth.response;
    const user = auth.user;

    const { id, status } = await params;
    const noteId = Number(id);
    if (!Number.isInteger(noteId) || noteId <= 0) {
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

    const ok = await toggleLike(noteId, status === "1", user);
    if (!ok)
      return jsonError(
        "We could not find that note. It may have been removed.",
        404,
      );
    const verb = status === "1" ? "liked" : "unliked";
    return jsonOk(null, `Note has been ${verb} successfully.`);
  },
);
