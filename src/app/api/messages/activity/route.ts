import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk } from "@/server/http";
import { latestChatActivity } from "@/features/messaging/services/chat-list.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/messages/activity — the timestamp of the newest message anywhere the
 * caller can see, in 4-5 document reads.
 *
 * The chat list itself costs around 108 reads to build. Polling it outright
 * meant paying that every few seconds for an answer that is almost always
 * "nothing new" — enough to burn a day's Firestore quota in about an hour.
 * Clients poll this instead and only refetch the list when the value changes.
 */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, { module: "messages" });
  if (auth.response) return auth.response;
  const user = auth.user;
  return jsonOk({ latest: await latestChatActivity(user) }, "OK");
});
