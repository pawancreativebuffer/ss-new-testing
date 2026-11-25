import { getBearerUser } from "@/server/auth/session";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { getProfile } from "@/features/settings/services/settings.service";

export const dynamic = "force-dynamic";

/** GET /api/profile — the authenticated user's profile (legacy `HomeControlller@profile`). */
export const GET = apiHandler(async (request: Request) => {
  const user = await getBearerUser(request, { writtenRole: true });
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);

  const profile = await getProfile(user);
  if (!profile)
    return jsonError(
      "We could not find that profile. It may have been removed.",
      404,
    );
  return jsonOk(profile, "OK");
});
