import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { conversationTypeSchema } from "@/features/conversations/schemas";
import { setConversationType } from "@/features/conversations/services/conversations.service";

/**
 * POST /api/conversations/update-conversation-type — toggle a parent's group conversation between
 * public (0) and private (1) (legacy `ConversationGroupController::updateConversationType`).
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request);
  if (auth.response) return auth.response;
  const body = await request.json().catch(() => null);
  const parsed = conversationTypeSchema.safeParse(body);
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);
  await setConversationType({
    ...parsed.data,
    admin_id: parsed.data.admin_id ?? auth.user.id,
  });
  return jsonOk(null, "Conversation type updated successfully.");
});
