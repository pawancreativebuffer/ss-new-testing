import { getBearerUser } from "@/server/auth/session";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { markSeen } from "@/features/messaging/services/messaging.service";

/**
 * GET /api/messages/seen-status/{user_id} — mark the messages from `user_id` to the auth user as
 * seen (legacy `MessageController::seenStatus`).
 */
export const GET = apiHandler(
  async (
    request: Request,
    { params }: { params: Promise<{ user_id: string }> },
  ) => {
    const user = await getBearerUser(request);
    if (!user)
      return jsonError("Your session has expired. Please sign in again.", 401);
    const { user_id } = await params;
    const fromId = Number(user_id);
    if (!Number.isFinite(fromId) || fromId <= 0) {
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        422,
      );
    }
    await markSeen(user.id, fromId);
    return jsonOk(null, "Message status changed successfully.");
  },
);
