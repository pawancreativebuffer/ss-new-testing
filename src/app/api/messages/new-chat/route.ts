import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk } from "@/server/http";
import { listStartableChats } from "@/features/messaging/services/chat-contacts.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/messages/new-chat — everyone the current user can start a chat with.
 *
 * Unlike `/api/messages/chat-list`, this includes people and students with no
 * conversation yet — that is the whole point of the "New message" sheet. Each
 * row's `id` is a chat id `/api/messages/thread` accepts as-is.
 */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, {
    module: "messages",
    needed: "write",
  });
  if (auth.response) return auth.response;
  const user = auth.user;
  return jsonOk(await listStartableChats(user), "OK");
});
