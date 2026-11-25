import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { deleteStudent } from "@/features/students/services/students.service";

/*
 * The office only. Taking a child off the roll ends their login, their family's
 * access and everything filed against them; that is the school's decision.
 */
/** DELETE /api/students/delete/:id — soft-delete a student (mirrors legacy `delete`). */
export const DELETE = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAdminApi(request, { module: "students" });
    if (auth.response) return auth.response;

    const { id } = await params;
    const kidId = Number(id);
    if (!Number.isInteger(kidId))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    const deleted = await deleteStudent(kidId, auth.user.id);
    if (!deleted)
      return jsonError(
        "We could not find that student. It may have been removed.",
        404,
      );
    return jsonOk({ id: kidId }, "Student deleted successfully");
  },
);
