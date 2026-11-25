import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { openGroup } from "@/features/conversations/services/conversations.service";

/**
 * GET /api/conversations/get-group-members?student_id=&chatType=school|office — fetch or create a
 * kid's group with its auto-populated members (legacy
 * `ConversationGroupController::getGroupMembersByKidId`).
 */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request);
  if (auth.response) return auth.response;
  const params = new URL(request.url).searchParams;
  const kidId = Number(params.get("student_id"));
  const chatType = params.get("chatType") === "office" ? "office" : "school";
  if (!Number.isFinite(kidId) || kidId <= 0) {
    return jsonError(
      "We could not tell which student that was. Please pick the student again.",
      422,
    );
  }
  const group = await openGroup(kidId, chatType, auth.user.id);
  if (!group)
    return jsonError(
      "We could not find that student. It may have been removed.",
      404,
    );
  return jsonOk(group);
});
