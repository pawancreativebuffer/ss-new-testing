import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { getParticipants } from "@/features/messaging/services/chat-participants.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/messages/thread/participants?chat=school:164 — who is in this chat.
 *
 * Works for every chat kind. Each person comes back with their role and a
 * section heading ("Parents", "Teachers", "Admins") so the app can group them
 * without knowing what any role number means.
 */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, { module: "messages" });
  if (auth.response) return auth.response;
  const user = auth.user;

  const chat = new URL(request.url).searchParams.get("chat");
  if (!chat)
    return jsonError(
      "We could not tell which chat that was. Please open it again from your messages.",
      422,
    );

  return jsonOk(await getParticipants(chat, user), "OK");
});
