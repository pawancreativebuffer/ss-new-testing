import { getBearerUser } from "@/server/auth/session";
import {
  apiHandler,
  jsonError,
  jsonOk,
  readBodyWithUpload,
} from "@/server/http";
import { profileFormSchema } from "@/features/settings/schemas";
import {
  getProfile,
  updateProfile,
} from "@/features/settings/services/settings.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/update-profile — update the authenticated user's profile (legacy
 * `HomeControlller@updateProfile`). JSON, or multipart when an avatar comes with it — the
 * service has always stored one, so a phone can now set it too. Teacher/parent
 * email/phone changes are routed to admin approval (same rule as the web form).
 */
export const POST = apiHandler(async (request: Request) => {
  const user = await getBearerUser(request, { writtenRole: true });
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);

  const read = await readBodyWithUpload(request, "image");
  if (!read) return jsonError("Please check the details and try again.", 400);

  const parsed = profileFormSchema.safeParse(read.body);
  if (!parsed.success)
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors,
    );

  const result = await updateProfile(user, parsed.data, read.file);
  if (!result.ok) return jsonError(result.error ?? "Could not update.", 422);

  const profile = await getProfile(user);
  const message = result.pendingFields.length
    ? `${result.pendingFields.join(" and ")} update request(s) sent to Admin for approval. Other details updated.`
    : "Profile updated successfully.";
  return jsonOk(profile, message);
});
