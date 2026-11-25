import { getBearerUser } from "@/server/auth/session";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { notificationListQuerySchema } from "@/features/notifications/schemas";
import { listNotifications } from "@/features/notifications/services/notifications.service";

export const dynamic = "force-dynamic";

/** GET /api/notification/get-notification — the user's notifications (legacy `getNotification`). */
export const GET = apiHandler(async (request: Request) => {
  const user = await getBearerUser(request, { writtenRole: true });
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);

  const url = new URL(request.url);
  const parsed = notificationListQuerySchema.safeParse(
    Object.fromEntries(url.searchParams),
  );
  if (!parsed.success)
    return jsonError(
      "We could not read that request. Please go back and try again.",
      422,
    );

  const result = await listNotifications(parsed.data, user.id);
  return jsonOk(result, "OK");
});
