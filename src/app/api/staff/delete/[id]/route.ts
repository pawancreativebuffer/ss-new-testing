import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { guardsSchoolAdmin } from "@/features/teachers/services/staff-access.service";
import { deleteTeacher } from "@/features/teachers/services/teachers.service";

/** DELETE /api/staff/delete/:id — soft-delete a staff member (mirrors legacy `delete`). */
export const DELETE = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAdminApi(request, {
      module: "staff",
      needed: "admin",
    });
    if (auth.response) return auth.response;

    const { id } = await params;
    const teacherId = Number(id);
    if (!Number.isInteger(teacherId))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    const refusal = await guardsSchoolAdmin(auth.user, teacherId);
    if (refusal) return jsonError(refusal, 403);
    const deleted = await deleteTeacher(teacherId, auth.user.id);
    if (!deleted)
      return jsonError(
        "We could not find that staff member. It may have been removed.",
        404,
      );
    return jsonOk({ id: teacherId }, "Staff deleted successfully");
  },
);
