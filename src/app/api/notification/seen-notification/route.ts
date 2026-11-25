import { getBearerUser } from "@/server/auth/session";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import {
  markAllSeen,
  markSeen,
} from "@/features/notifications/services/notifications.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/notification/seen-notification?id= — mark one notification seen, or all when `id` is
 * omitted (legacy `seenNotification`).
 */
export const GET = apiHandler(async (request: Request) => {
  const user = await getBearerUser(request, { writtenRole: true });
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);

  const url = new URL(request.url);
  const idParam = url.searchParams.get("id");
  if (idParam) {
    const id = Number(idParam);
    if (!Number.isInteger(id) || id <= 0)
      return jsonError(
        "We could not tell which notification that was. Please reopen your notifications and try again.",
        422,
      );
    await markSeen(id, user.id);
  } else {
    await markAllSeen(user.id);
  }
  return jsonOk(null, "Notification marked as seen.");
});
