import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { reactToMessage } from "@/features/messaging/services/chat-thread.service";

export const dynamic = "force-dynamic";

/** One emoji per tap; anything longer is a paste, not a reaction. */
const MAX_EMOJI_LENGTH = 8;

/**
 * POST /api/messages/thread/react — add or remove your reaction to a message.
 *
 * The same call toggles: sending an emoji you already reacted with removes it,
 * which is what tapping it again means everywhere else. Returns the message with
 * its updated reaction map, so the client never has to guess the new counts.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, {
    module: "messages",
    needed: "write",
  });
  if (auth.response) return auth.response;
  const user = auth.user;

  const body = (await request.json().catch(() => ({}))) as {
    chat?: string;
    message_id?: string;
    emoji?: string;
  };
  if (!body.chat)
    return jsonError(
      "We could not tell which chat that was. Please open it again from your messages.",
      422,
    );
  if (!body.message_id)
    return jsonError(
      "We could not tell which message that was. Please open the chat again and try.",
      422,
    );

  const emoji = body.emoji?.trim();
  if (!emoji || [...emoji].length > MAX_EMOJI_LENGTH) {
    return jsonError("Pick one emoji.", 422);
  }

  return jsonOk(
    await reactToMessage(body.chat, user, body.message_id, emoji),
    "OK",
  );
});
