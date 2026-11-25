import { getBearerUser, getCurrentUser } from "@/server/auth/session";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { saveUpload } from "@/server/storage";
import {
  isAllowedUploadType,
  maxBytesFor,
  tooLargeMessage,
  UPLOAD_CATEGORIES,
  type UploadCategory,
} from "@/server/storage/uploads";

export const dynamic = "force-dynamic";

/**
 * POST /api/storage/upload — Server-side upload handler (fallback when direct S3 upload is blocked by CORS).
 *
 * Receives multipart FormData with:
 * - file: File
 * - category: UploadCategory
 * - scope?: string
 */
export const POST = apiHandler(async (request: Request) => {
  const user =
    (await getBearerUser(request, { writtenRole: true })) ??
    (await getCurrentUser());
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);

  const formData = await request.formData().catch(() => null);
  if (!formData)
    return jsonError("We could not read what was sent. Please try again.", 400);

  const file = formData.get("file");
  if (!file || !(file instanceof File)) {
    return jsonError("Choose a file to upload.", 422);
  }

  const category = (formData.get("category") as string) || "misc";
  if (!UPLOAD_CATEGORIES.includes(category as UploadCategory)) {
    return jsonError(
      "We could not tell where to save that file. Please try again.",
      422,
    );
  }

  if (!isAllowedUploadType(file.type || "application/octet-stream")) {
    return jsonError(
      "That kind of file cannot be uploaded. Please choose a photo, a video, a PDF or an Office document.",
      422,
    );
  }

  const contentType = file.type || "application/octet-stream";
  if (file.size > maxBytesFor(contentType)) {
    return jsonError(tooLargeMessage(contentType), 422);
  }

  const scope = formData.get("scope");
  const dir =
    scope && typeof scope === "string" ? `${category}/${scope}` : category;

  const stored = await saveUpload(file, dir);

  return jsonOk(
    {
      key: stored.path,
      url: stored.url,
      filename: file.name,
      content_type: file.type,
      size: file.size,
    },
    "File uploaded successfully",
  );
});
