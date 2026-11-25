import { z } from "zod";

import { getBearerUser, mintApiToken } from "@/server/auth/session";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { buildApiAuthPayload } from "@/features/auth/api-payload";
import { accountToSwitchTo } from "@/features/auth/services/linked-accounts.service";

const schema = z.object({ user_id: z.coerce.number().int().positive() });

/**
 * POST /api/auth/switch-account — become the caller's other account.
 *
 * The reply is the login reply: a fresh token and the user behind it, so the
 * app simply signs in with what comes back and the whole flow follows the new
 * role. No OTP — the person has already proved this phone number is theirs, and
 * both accounts hang off that same number.
 */
export const POST = apiHandler(async (request: Request) => {
  const user = await getBearerUser(request, { writtenRole: true });
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("Choose an account to switch to.", 422);

  const target = await accountToSwitchTo(user.id, parsed.data.user_id);
  if (!target) return jsonError("That account is not linked to yours.", 403);

  /* The long life of the token is kept: switching is not a new sign-in, and
     asking for the code again on the way back would make it one. */
  const token = await mintApiToken(target, true);
  return jsonOk(
    buildApiAuthPayload(target, token),
    `Switched to ${target.name ?? "your other account"}`,
  );
});
