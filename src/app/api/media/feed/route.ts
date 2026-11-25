import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk, validationError } from "@/server/http";
import { feedQuerySchema } from "@/features/media/schemas";
import { listFeed } from "@/features/media/services/media.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/media/feed — the wall, for whoever is asking.
 *
 * One endpoint for every role. The `tab` says what kind of thing to show; how
 * far it reaches is the server's decision, never the caller's — a parent's wall
 * is the school's posts plus their own children's, a teacher's is the school's
 * plus the rooms they teach, and the office sees everything.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, { module: "media" });
  if (auth.response) return auth.response;
  const user = auth.user;

  const parsed = feedQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success) return validationError(parsed.error);

  return jsonOk(await listFeed(parsed.data, user), "OK");
});
