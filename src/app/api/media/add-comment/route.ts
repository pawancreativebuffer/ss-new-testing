import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { addCommentSchema } from "@/features/media/schemas";
import { addComment } from "@/features/media/services/media.service";

/** POST /api/media/add-comment — add a comment to a post (legacy `addComment`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, {
    module: "media",
    needed: "write",
  });
  if (auth.response) return auth.response;
  const user = auth.user;

  const body = await request.json().catch(() => null);
  const parsed = addCommentSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }
  const id = await addComment(parsed.data, user);
  return jsonOk({ id }, "Comment added successfully.");
});
