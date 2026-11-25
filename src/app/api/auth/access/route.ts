import { ROLE } from "@/config/constants";
import { getBearerUser } from "@/server/auth/session";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { fullAccessFor } from "@/server/rbac/access";

export const dynamic = "force-dynamic";

/**
 * GET /api/auth/access — what the signed-in person's role reaches.
 *
 * For staff under a written role, every module with its level (none, read,
 * write, admin) and the students it is about, read fresh on each call so a
 * change made on the Roles page reaches the app the next time it asks. For
 * the built-in roles it is `null`: the app keeps their own rules, exactly as
 * the web does.
 */
export const GET = apiHandler(async (request: Request) => {
  const user = await getBearerUser(request, { writtenRole: true });
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);
  const access = user.role === ROLE.CUSTOM ? await fullAccessFor(user) : null;
  return jsonOk({ role: user.role, access }, "OK");
});
