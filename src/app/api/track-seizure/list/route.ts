import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { seizureListQuerySchema } from "@/features/medical/schemas";
import { listSeizures } from "@/features/medical/services/seizures.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/track-seizure/list — paginated seizures, id DESC, eager kid + user
 * (mirrors legacy API `list`). `perPage` aliases `pageSize`.
 *
 * How far the list reaches is the server's decision: the office reads the
 * school, a teacher the children of their own rooms. `limit=0` still asks for
 * one full answer, now capped at the 500 every other list shares.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "seizures" });
  if (auth.response) return auth.response;

  const params = (await request.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  // Legacy uses `perPage`; map it onto our `pageSize` if present.
  if (params.perPage != null && params.pageSize == null)
    params.pageSize = params.perPage;

  const parsed = seizureListQuerySchema.safeParse(params);
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const result = await listSeizures(parsed.data, auth.user);
  return jsonOk(result, "OK");
});
