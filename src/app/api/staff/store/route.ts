import { authorizeAdminApi } from "@/server/auth/api-guard";
import {
  apiHandler,
  jsonError,
  jsonOk,
  readBodyWithUpload,
} from "@/server/http";
import { teacherFormSchema } from "@/features/teachers/schemas";
import { paySave } from "@/features/teachers/services/pay-access";
import { mayGiveRole } from "@/features/teachers/services/staff-access.service";
import { createTeacher } from "@/features/teachers/services/teachers.service";

/**
 * POST /api/staff/store — create a staff member (mirrors legacy `store`).
 *
 * JSON, or multipart when a photo comes with it. The service has always taken
 * an avatar and put it on S3; only this route was handing it `null`, so a phone
 * could create staff but never give them a face.
 */
export const POST = apiHandler(async (request: Request) => {
  /* Adding staff is Admin on Staff list for a written role; Write only edits. */
  const auth = await authorizeAdminApi(request, {
    module: "staff",
    needed: "admin",
  });
  if (auth.response) return auth.response;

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

  if (!(await mayGiveRole(auth.user, null)))
    parsed.data.access_role_id = undefined;
  const result = await createTeacher(
    await paySave(auth.user, parsed.data),
    auth.user.id,
    read.file,
  );
  if (!result.ok) return jsonError(result.error, 422);
  return jsonOk({ id: result.id }, "Staff created successfully", 201);
});
