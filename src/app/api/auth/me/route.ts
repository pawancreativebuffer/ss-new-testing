import { getBearerUser } from "@/server/auth/session";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { roleName } from "@/features/auth/types";

export const dynamic = "force-dynamic";

/** GET /api/auth/me — current user from the Bearer access token. */
export const GET = apiHandler(async (request: Request) => {
  const user = await getBearerUser(request, { writtenRole: true });
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);
  return jsonOk({ ...user, roleName: roleName(user.role) }, "OK");
});
