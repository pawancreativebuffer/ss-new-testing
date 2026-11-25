import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, fileOrKey, jsonError, jsonOk } from "@/server/http";
import { uploadMediaSchema } from "@/features/media/schemas";
import { uploadMedia } from "@/features/media/services/media.service";

/** POST /api/media/post-media-store — upload one media file (legacy `postMediaStore`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, {
    module: "media",
    needed: "write",
  });
  if (auth.response) return auth.response;
  const user = auth.user;

  const form = await request.formData().catch(() => null);
  if (!form)
    return jsonError("We could not read what was sent. Please try again.", 422);
  const studentId = form.get("student_id");
  const parsed = uploadMediaSchema.safeParse({
    student_id: studentId === null || studentId === "" ? undefined : studentId,
  });
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);
  const file = await fileOrKey(form, "file");
  if (!file) return jsonError("Choose a file to upload.", 422);

  const id = await uploadMedia(parsed.data.student_id, file, user);
  return jsonOk({ id }, "Media uploaded successfully.");
});
