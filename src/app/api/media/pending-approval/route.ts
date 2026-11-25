import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { postListQuerySchema } from "@/features/media/schemas";
import { listPosts } from "@/features/media/services/media.service";

export const dynamic = "force-dynamic";

/** POST /api/media/pending-approval — posts with status filter (legacy `pendingApproval`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, { module: "media" });
  if (auth.response) return auth.response;
  const user = auth.user;

  const parsed = postListQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const result = await listPosts(parsed.data, user);
  return jsonOk(result, "OK");
});
