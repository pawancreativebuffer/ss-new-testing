import { getBearerUser } from "@/server/auth/session";
import { apiHandler, fileOrKey, jsonError, jsonOk } from "@/server/http";
import type { Uploadable } from "@/server/storage";
import { takeUploadedKey } from "@/server/storage/uploads";
import { sendMessageSchema } from "@/features/messaging/schemas";
import {
  sendChatMessage,
  type ChatAudience,
} from "@/features/messaging/services/messaging.service";

/**
 * POST /api/messages/store — send a direct message (legacy `MessageController::store`). Accepts
 * JSON `{ receiver_id, message }` or multipart form-data with an optional `file`. The body and/or
 * a file is required.
 */
export const POST = apiHandler(async (request: Request) => {
  const user = await getBearerUser(request);
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);

  const contentType = request.headers.get("content-type") ?? "";
  let payload: { receiver_id?: unknown; message?: unknown };
  let file: Uploadable | null = null;

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    payload = {
      receiver_id: form.get("receiver_id"),
      message: form.get("message"),
    };
    file = await fileOrKey(form, "file");
  } else {
    const body = (await request.json().catch(() => ({}))) as typeof payload & {
      file_key?: string;
    };
    payload = body;
    // The attachment is already on S3; only its key travels with the message.
    const key = await takeUploadedKey(body.file_key);
    if (key) file = { key };
  }

  const parsed = sendMessageSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }
  if (!parsed.data.message && !file) {
    return jsonError("Type a message or attach a file.", 422);
  }

  const audience: ChatAudience =
    new URL(request.url).searchParams.get("audience") === "admin"
      ? "admin"
      : "staff";
  const data = await sendChatMessage(parsed.data, user, audience, file);
  return jsonOk(data, "Message sent successfully.");
});
