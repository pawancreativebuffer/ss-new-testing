import { getBearerUser } from "@/server/auth/session";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { unseenCount } from "@/features/notifications/services/notifications.service";

export const dynamic = "force-dynamic";

/** GET /api/notification/unseen-notification-count — unseen count (legacy `unseenNotificationcount`). */
export const GET = apiHandler(async (request: Request) => {
  const user = await getBearerUser(request, { writtenRole: true });
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);
  const count = await unseenCount(user.id);
  return jsonOk({ count }, "OK");
});
