import { getBearerUser } from "@/server/auth/session";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { linkedAccountsFor } from "@/features/auth/services/linked-accounts.service";

/**
 * GET /api/auth/linked-accounts — the other account this person holds.
 *
 * A member of staff who is also a parent at the school has two accounts on one
 * phone number. This says which, so the app can offer the switch; an empty list
 * means there is nothing to switch to and no button to show.
 */
export const GET = apiHandler(async (request: Request) => {
  const user = await getBearerUser(request, { writtenRole: true });
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);
  return jsonOk({ accounts: await linkedAccountsFor(user.id) }, "OK");
});
