import { authorizeAdminApi } from "@/server/auth/api-guard";
import {
  apiHandler,
  jsonError,
  jsonOk,
  readBodyWithUpload,
} from "@/server/http";
import { teacherFormSchema } from "@/features/teachers/schemas";
import { paySave } from "@/features/teachers/services/pay-access";
import {
  guardsSchoolAdmin,
  mayGiveRole,
  statusToSave,
} from "@/features/teachers/services/staff-access.service";
import {
  getTeacher,
  updateTeacher,
} from "@/features/teachers/services/teachers.service";

/**
 * POST /api/staff/update/:id — update a staff member (mirrors legacy `update`).
 *
 * JSON, or multipart when a new photo comes with it. Sending no photo keeps the
 * one already on file; sending one replaces it and the old object is removed
 * from S3 by the service.
 */
export const POST = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAdminApi(request, {
      module: "staff",
      needed: "write",
    });
    if (auth.response) return auth.response;

    const { id } = await params;
    const teacherId = Number(id);
    if (!Number.isInteger(teacherId))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    const read = await readBodyWithUpload(request, "image");
    if (!read) return jsonError("Please check the details and try again.", 400);

    const parsed = teacherFormSchema.safeParse(read.body);
    if (!parsed.success) {
      return jsonError(
        "Please check the details and try again.",
        422,
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      );
    }

    const refusal = await guardsSchoolAdmin(auth.user, teacherId);
    if (refusal) return jsonError(refusal, 403);
    const target = await getTeacher(teacherId);
    if (
      !(await mayGiveRole(
        auth.user,
        target?.user_id != null ? Number(target.user_id) : null,
      ))
    ) {
      parsed.data.access_role_id = undefined;
    }
    parsed.data.status = await statusToSave(
      auth.user,
      parsed.data.status,
      target?.status,
    );

    const result = await updateTeacher(
      teacherId,
      await paySave(auth.user, parsed.data),
      auth.user.id,
      read.file,
    );
    if (!result.ok) {
      return jsonError(
        result.error,
        result.error ===
          "We could not find that staff member. It may have been removed."
          ? 404
          : 422,
      );
    }
    return jsonOk({ id: result.id }, "Staff updated successfully");
  },
);
