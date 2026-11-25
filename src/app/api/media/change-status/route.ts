import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { changePostStatusSchema } from "@/features/media/schemas";
import { changePostStatus } from "@/features/media/services/media.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/media/change-status — approve (1) or reject (0) one post.
 *
 * The note side has had `POST /api/note/change-status` all along; media had the
 * service and the dashboard action but no door for the app, so a phone could
 * see the approval queue and not act on it.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAdminApi(request, { module: "media" });
  if (auth.response) return auth.response;

  const parsed = changePostStatusSchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const ok = await changePostStatus(parsed.data, auth.user);
  if (!ok)
    return jsonError(
      "We could not find that post. It may have been removed.",
      404,
    );
  return jsonOk({ id: parsed.data.id }, "Status updated");
});
