import type { NextRequest } from "next/server";

import { ROLE } from "@/config/constants";
import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk, validationError } from "@/server/http";
import { kidScopeFor } from "@/server/rbac/access";
import { insightsQuerySchema } from "@/features/media/schemas";
import { mediaInsights } from "@/features/media/services/media.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/media/insights — what the school got back for what it posted.
 *
 * The office's alone: it reads across every family's posts, which is exactly
 * the reach no teacher and no parent should have.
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

  const parsed = insightsQuerySchema.safeParse(
    Object.fromEntries(request.nextUrl.searchParams),
  );
  if (!parsed.success) return validationError(parsed.error);

  return jsonOk(await mediaInsights(parsed.data), "OK");
});
