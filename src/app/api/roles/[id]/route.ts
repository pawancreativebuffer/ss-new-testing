import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { deleteRole, holdsRole } from "@/features/roles/services/roles.service";

export const dynamic = "force-dynamic";

/**
 * DELETE /api/roles/{id} — remove a role nobody holds.
 *
 * A soft delete: the role stays on file for the log and for the people who
 * once held it. A built-in role, or one somebody still holds, is refused.
 * School Admin only.
 */
export const DELETE = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAdminApi(request);
    if (auth.response) return auth.response;

    const roleId = Number((await params).id);
    if (!Number.isInteger(roleId) || roleId <= 0) {
      return jsonError("We could not tell which role that was.", 422);
    }
    if (await holdsRole(auth.user, roleId)) {
      return jsonError("You cannot remove the role you hold.", 403);
    }

    await deleteRole(roleId, auth.user);
    return jsonOk({ id: roleId }, "Role removed");
  },
);
