import { getBearerUser } from "@/server/auth/session";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { listContacts } from "@/features/messaging/services/messaging.service";

/**
 * GET /api/messages/contact-list — teachers + parents the user can message, annotated with the
 * last message and unseen count (legacy `MessageController::getContactList`). `?search=` filters
 * by name.
 */
export const GET = apiHandler(async (request: Request) => {
  const user = await getBearerUser(request);
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);
  const search = new URL(request.url).searchParams.get("search") ?? undefined;
  const data = await listContacts(user, search?.trim() || undefined);
  return jsonOk(data);
});
