import type { NextRequest } from "next/server";

import { ROLE } from "@/config/constants";
import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { kidScopeFor } from "@/server/rbac/access";
import { listUploaders } from "@/features/media/services/media.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/media/uploaders — who has posted, for the office's wall filter.
 *
 * Admin-only, like the filter it fills: it names every member of staff who has
 * ever posted, which is not a list a parent or another teacher should be able
 * to read.
 */
export const GET = apiHandler(async (request: NextRequest) => {
  const auth = await authorizeAdminApi(request, { module: "media" });
  if (auth.response) return auth.response;
  /* The whole school's numbers: a written role needs Admin reaching every
     student, as on the web. */
  if (
    auth.user.role === ROLE.CUSTOM &&
    (await kidScopeFor(auth.user, "media")) !== undefined
  ) {
    return jsonError("Only the office can see the whole school's media.", 403);
  }

  return jsonOk(await listUploaders(), "OK");
});
