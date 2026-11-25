import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk } from "@/server/http";
import { listChats } from "@/features/messaging/services/chat-list.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/messages/chat-list — every chat the caller can see, in one call, with the
 * filter chips for their role.
 *
 * The mobile app shows a single chat list (student groups, private conversations, admin and
 * staff 1:1, staff groups) behind role-based filters. Assembling that client-side would mean
 * four round trips every time the list opens, and would put the "who can see which chat"
 * rules — which live in the SQL roster (rooms, `kid_parents`) — inside the app, where a
 * mistake leaks someone else's conversation. Both reasons put it here.
 *
 * Scope follows the caller: a Teacher sees their rooms' students, a Parent only their own
 * children (and no staff/admin lists at all), Admin / School Admin see everything.
 *
 * Bearer token, no school-portal role gate — parents use this too.
 */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, { module: "messages" });
  if (auth.response) return auth.response;
  const user = auth.user;

  return jsonOk(await listChats(user), "OK");
});
