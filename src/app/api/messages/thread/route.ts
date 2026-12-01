import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, fileOrKey, jsonError, jsonOk } from "@/server/http";
import type { Uploadable } from "@/server/storage";
import { takeUploadedKey } from "@/server/storage/uploads";
import {
  deleteMessage,
  editMessage,
  getThread,
  postMessage,
} from "@/features/messaging/services/chat-thread.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/messages/thread?chat=school:128 — the messages of one chat.
 * POST /api/messages/thread — send a message into it.
 *
 * One endpoint for every kind of chat. The `chat` id is exactly what
 * `/api/messages/chat-list` returned (`school:<kidId>`, `office:<kidId>`,
 * `group:<groupId>`, `staff:<userId>`, `admin:<userId>`, `private:<conversationId>`),
 * and the server maps it to the right Firestore collection and document. Splitting this
 * into one endpoint per kind would push "which endpoint for which chat" into the app,
 * where a wrong guess opens the wrong conversation.
 *
 * Bearer token, no school-portal role gate — parents use this too.
 */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, { module: "messages" });
  if (auth.response) return auth.response;
  const user = auth.user;

  const params = new URL(request.url).searchParams;
  const chat = params.get("chat");
  if (!chat)
    return jsonError(
      "We could not tell which chat that was. Please open it again from your messages.",
      422,
    );

  // `before` = the oldest message the caller already has. These chats carry
  // history from long before this app existed, so paging back has to be
  // possible — a fixed cap would put the older half permanently out of reach.
  const before = params.get("before");
  const rawLimit = Number(params.get("limit"));
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : undefined;

  return jsonOk(await getThread(chat, user, before, limit), "OK");
});

export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, {
    module: "messages",
    needed: "write",
  });
  if (auth.response) return auth.response;
  const user = auth.user;

  const contentType = request.headers.get("content-type") ?? "";
  let chat: string | null = null;
  let message: string | null = null;
  let file: Uploadable | null = null;
  // Only the id of the quoted message travels; the server reads the message
  // itself to build the quote, so nobody can put words in another's mouth.
  let replyTo: string | null = null;

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    chat =
      typeof form.get("chat") === "string" ? String(form.get("chat")) : null;
    message =
      typeof form.get("message") === "string"
        ? String(form.get("message"))
        : null;
    replyTo =
      typeof form.get("reply_to") === "string"
        ? String(form.get("reply_to"))
        : null;
    file = await fileOrKey(form, "file");
  } else {
    const body = (await request.json().catch(() => ({}))) as {
      chat?: string;
      message?: string;
      reply_to?: string;
      file_key?: string;
    };
    chat = body.chat ?? null;
    message = body.message ?? null;
    replyTo = body.reply_to ?? null;
    // The attachment is already on S3; only its key travels with the message.
    const key = await takeUploadedKey(body.file_key);
    if (key) file = { key };
  }

  if (!chat)
    return jsonError(
      "We could not tell which chat that was. Please open it again from your messages.",
      422,
    );
  const trimmed = message?.trim() || null;
  if (!trimmed && !file) {
    return jsonError("Type a message or attach a file.", 422);
  }

  return jsonOk(
    await postMessage(chat, user, trimmed, file, replyTo),
    "Message sent successfully.",
  );
});

/**
 * PATCH /api/messages/thread — edit a message you sent.
 *
 * Whether you may edit it is decided from the stored document (sender + age),
 * never from what the request claims, so an edited client gets the same answer.
 */
export const PATCH = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, {
    module: "messages",
    needed: "write",
  });
  if (auth.response) return auth.response;
  const user = auth.user;

  const body = (await request.json().catch(() => ({}))) as {
    chat?: string;
    message_id?: string;
    message?: string;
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

  const text = body.message?.trim();
  if (!text) return jsonError("Type a message to send.", 422);

  return jsonOk(
    await editMessage(body.chat, user, body.message_id, text),
    "Message updated successfully.",
  );
});

/**
 * DELETE /api/messages/thread?chat=…&message_id=… — soft-delete your own message.
 *
 * The message keeps its place with a placeholder body: the legacy portal reads
 * the same documents and derives counts from `message_count`, so removing the
 * document outright would shift what it shows.
 */
export const DELETE = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, {
    module: "messages",
    needed: "admin",
  });
  if (auth.response) return auth.response;
  const user = auth.user;

  const params = new URL(request.url).searchParams;
  const chat = params.get("chat");
  const messageId = params.get("message_id");
  if (!chat)
    return jsonError(
      "We could not tell which chat that was. Please open it again from your messages.",
      422,
    );
  if (!messageId)
    return jsonError(
      "We could not tell which message that was. Please open the chat again and try.",
      422,
    );

  return jsonOk(
    await deleteMessage(chat, user, messageId),
    "Message deleted successfully.",
  );
});
