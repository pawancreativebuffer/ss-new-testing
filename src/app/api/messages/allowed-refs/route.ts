import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk } from "@/server/http";
import { allowedChatRefs } from "@/features/messaging/services/chat-refs.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/messages/allowed-refs — the chat ids this user is allowed into.
 *
 * Ids only, no previews, and **no Firestore reads at all** — membership lives
 * entirely in MySQL. The socket server calls this once per connection to decide
 * which rooms to join a client to, rather than working it out itself: two copies
 * of that rule would eventually disagree, and the copy that drifted would be the
 * one handing someone a conversation they cannot see in their own list.
 */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, { module: "messages" });
  if (auth.response) return auth.response;
  const user = auth.user;
  return jsonOk({ refs: await allowedChatRefs(user) }, "OK");
});
