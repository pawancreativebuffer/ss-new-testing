import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { deleteGroup } from "@/features/staff-groups/services/staff-groups.service";

/**
 * DELETE /api/group-messages/staff-group/{id} — delete a staff group and its members
 * (legacy `StaffGroupController::deleteGroup`).
 */
export const DELETE = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeSchoolApi(request);
    if (auth.response) return auth.response;
    const { id } = await params;
    const ok = await deleteGroup(Number(id), auth.user.id);
    if (!ok)
      return jsonError(
        "We could not find that group. It may have been removed.",
        404,
      );
    return jsonOk(null, "Staff group and its members deleted successfully");
  },
);
