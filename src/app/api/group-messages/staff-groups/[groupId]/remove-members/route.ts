import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { removeMembersSchema } from "@/features/staff-groups/schemas";
import { removeMembers } from "@/features/staff-groups/services/staff-groups.service";

/**
 * POST /api/group-messages/staff-groups/{groupId}/remove-members — remove members from a staff
 * group (legacy `StaffGroupController::removeGroupMembers`).
 */
export const POST = apiHandler(
  async (
    request: Request,
    { params }: { params: Promise<{ groupId: string }> },
  ) => {
    const auth = await authorizeSchoolApi(request);
    if (auth.response) return auth.response;
    const { groupId } = await params;
    const body = await request.json().catch(() => null);
    const parsed = removeMembersSchema.safeParse(body);
    if (!parsed.success)
      return jsonError("Please check the details and try again.", 422);
    await removeMembers(Number(groupId), parsed.data.member_ids);
    return jsonOk(null, "Selected members removed from the group successfully");
  },
);
