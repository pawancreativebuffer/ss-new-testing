import { getBearerUser } from "@/server/auth/session";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import {
  getChatThread,
  type ChatAudience,
} from "@/features/messaging/services/messaging.service";

/**
 * GET /api/messages/single-user-message/{id}/{role} — the thread between the auth user and user
 * `id` (legacy `getSingleUserMessage`). Opening the thread marks the other party's messages as
 * seen. `role` is accepted for legacy URL parity but the user is resolved by id.
 */
export const GET = apiHandler(
  async (
    request: Request,
    { params }: { params: Promise<{ id: string; role: string }> },
  ) => {
    const user = await getBearerUser(request);
    if (!user)
      return jsonError("Your session has expired. Please sign in again.", 401);
    const { id } = await params;
    const otherId = Number(id);
    if (!Number.isFinite(otherId) || otherId <= 0) {
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        422,
      );
    }
    // Which chat — staff or admin. The legacy app decided this from the
    // client's `type`; here it comes from a query param, defaulting to staff.
    const audience: ChatAudience =
      new URL(request.url).searchParams.get("audience") === "admin"
        ? "admin"
        : "staff";
    const thread = await getChatThread(user, otherId, audience);
    if (!thread)
      return jsonError(
        "We could not find that account. It may have been removed.",
        404,
      );
    return jsonOk(thread);
  },
);
