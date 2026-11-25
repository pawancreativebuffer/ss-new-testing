import { getBearerUser } from "@/server/auth/session";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { passwordChangeSchema } from "@/features/settings/schemas";
import { changePassword } from "@/features/settings/services/settings.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/change-password — the signed-in person changes their own password.
 *
 * The web has had this as a server action since the portal was built; the phone
 * had no way to reach it, which mattered once staff started being created with
 * a shared starting password. Anyone signed in may change their own — the
 * current password is the proof, and the service checks it.
 */
export const POST = apiHandler(async (request: Request) => {
  const user = await getBearerUser(request, { writtenRole: true });
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);

  const body = await request.json().catch(() => null);
  const parsed = passwordChangeSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors,
    );
  }

  const result = await changePassword(user, parsed.data);
  if (!result.ok) {
    return jsonError(result.error ?? "Could not change the password.", 422);
  }
  return jsonOk(null, "Password changed successfully");
});
