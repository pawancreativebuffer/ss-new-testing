import { ROLE } from "@/config/constants";
import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { kidScopeFor } from "@/server/rbac/access";
import { responseListQuerySchema } from "@/features/questionnaires/schemas";
import { listResponseUsers } from "@/features/questionnaires/services/questionnaires.service";

export const dynamic = "force-dynamic";

/*
 * The office reads the answers.
 *
 * This is the list every family's drop-off screening hangs off, and it asked
 * only for a token — the same gap the question endpoints beside it had, where
 * any account could rewrite what the school asks. Writing the questions is
 * already the office's; reading the answers is too.
 */
/**
 * GET /api/questionnaire/get-questionnaire-user-list — users who have responded, paginated +
 * searchable (legacy `getQuestionnaireUserList`).
 */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeAdminApi(request, {
    module: "questionnaire",
    needed: "admin",
  });
  if (auth.response) return auth.response;
  /* Who answered, across families: a written role reads it only with every
     student in reach, as on the web. */
  if (
    auth.user.role === ROLE.CUSTOM &&
    (await kidScopeFor(auth.user, "questionnaire")) !== undefined
  ) {
    return jsonError("Only the office can read every family's answers.", 403);
  }

  const url = new URL(request.url);
  const parsed = responseListQuerySchema.safeParse(
    Object.fromEntries(url.searchParams),
  );
  if (!parsed.success)
    return jsonError(
      "We could not read that request. Please go back and try again.",
      422,
    );

  const result = await listResponseUsers(parsed.data, auth.user);
  return jsonOk(result, "OK");
});
