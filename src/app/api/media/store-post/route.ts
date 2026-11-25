import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { createPostSchema } from "@/features/media/schemas";
import { createPost } from "@/features/media/services/media.service";

/** POST /api/media/store-post — create a post from uploaded media ids (legacy `storePost`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, {
    module: "media",
    needed: "write",
  });
  if (auth.response) return auth.response;
  const user = auth.user;

  const body = await request.json().catch(() => null);
  const parsed = createPostSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }
  const id = await createPost(parsed.data, user);
  return jsonOk({ id }, "Post created successfully.");
});
