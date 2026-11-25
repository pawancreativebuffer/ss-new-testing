import { z } from "zod";

import { getBearerUser, getCurrentUser } from "@/server/auth/session";
import { apiHandler, jsonError, jsonOk, validationError } from "@/server/http";
import { isS3Configured } from "@/server/storage/s3.client";
import { getPresignedUploadUrl } from "@/server/storage/s3.service";
import {
  buildUploadKey,
  isAllowedUploadType,
  maxBytesFor,
  tooLargeMessage,
  UPLOAD_CATEGORIES,
} from "@/server/storage/uploads";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  /** Which shelf the file belongs on — never a raw path from the client. */
  category: z.enum(UPLOAD_CATEGORIES),
  /**
   * The row this file hangs off, for the categories that are filed per record
   * (an incident's signatures, a day's attendance). Digits, dashes, nothing else.
   */
  scope: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{1,40}$/, "Invalid scope")
    .optional(),
  /** The name on the phone — only its extension survives. */
  filename: z.string().trim().min(1).max(255),
  content_type: z.string().trim().min(1).max(255),
  /** Bytes, so an oversized file is refused before it is sent, not after. */
  size: z.coerce.number().int().positive().optional(),
});

/**
 * POST /api/storage/upload-url — a one-time URL for uploading a file straight to S3.
 *
 * The client asks for a URL, PUTs the bytes to it, and then sends the returned
 * `key` with the form it belongs to. Nothing passes through this server, which
 * is the whole point: a 40 MB video used to be read into memory here and
 * written out again, and every upload was as slow as the app's own hosting.
 *
 * What the client cannot do is choose where the file lands. It names a
 * category, and the key is built here — same shape `saveUpload()` has always
 * written — so no request can put a file over somebody else's, or outside
 * `storage/`.
 *
 * Signed in is all that is required: every role uploads something (a parent
 * signs a drop-off, a teacher posts a photo). What the file is later attached
 * to is checked by the endpoint it is attached to.
 */
export const POST = apiHandler(async (request: Request) => {
  const user =
    (await getBearerUser(request, { writtenRole: true })) ??
    (await getCurrentUser());
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);

  if (!isS3Configured()) {
    return jsonError(
      "Uploading straight from this device is not available right now. Please try again later.",
      503,
    );
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return validationError(parsed.error);

  const { category, scope, filename, content_type, size } = parsed.data;

  if (!isAllowedUploadType(content_type)) {
    return jsonError(
      "That kind of file cannot be uploaded. Please choose a photo, a video, a PDF or an Office document.",
      422,
    );
  }
  if (size != null && size > maxBytesFor(content_type)) {
    return jsonError(tooLargeMessage(content_type), 422);
  }

  const key = buildUploadKey({
    category,
    scope,
    filename,
    contentType: content_type,
  });
  if (!key)
    return jsonError("We could not save that file. Please try again.", 422);

  const url = await getPresignedUploadUrl(key, {
    contentType: content_type,
    expiresIn: 900,
  });

  return jsonOk(
    { key, url, content_type, expires_in: 900 },
    "Upload URL created",
  );
});
