import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk, validationError } from "@/server/http";
import { recordViewsSchema } from "@/features/media/schemas";
import { recordViews } from "@/features/media/services/media.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/media/views — posts that were actually looked at.
 *
 * Sent in batches as the wall scrolls: a thumb passes twenty photos in seconds,
 * and twenty requests for that would cost more than the pictures. Ids the
 * caller may not read are dropped, so nobody can inflate a post's reach by
 * naming posts they never saw.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, { module: "media" });
  if (auth.response) return auth.response;
  const user = auth.user;

  const parsed = recordViewsSchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success) return validationError(parsed.error);

  const counted = await recordViews(parsed.data, user);
  return jsonOk({ counted }, "OK");
});
