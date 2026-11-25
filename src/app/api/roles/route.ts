import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import {
  ACCESS_MODULES,
  ROLE_SCOPE_LABEL,
  ROLE_SCOPE_ORDER,
} from "@/features/roles/modules";
import { roleFormSchema } from "@/features/roles/schemas";
import {
  holdsRole,
  listRoles,
  saveRole,
} from "@/features/roles/services/roles.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/roles — the roles the office has, and what a role can be given.
 *
 * The same list the portal's Roles page shows — School admin and Parent are
 * not on it; Staff is, to look at and copy — with every module the form
 * lists (under the menu's own headings) and the students a role can be about,
 * so the app draws the same form from the server rather than its own copy.
 * School Admin only — no written role reaches roles.
 */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeAdminApi(request);
  if (auth.response) return auth.response;

  return jsonOk(
    {
      roles: await listRoles(),
      modules: ACCESS_MODULES,
      scopes: ROLE_SCOPE_ORDER.map((value) => ({
        value,
        label: ROLE_SCOPE_LABEL[value],
      })),
    },
    "OK",
  );
});

/**
 * POST /api/roles — write a new role, or change one (`id`).
 *
 * The body is the portal's form: a name, what it is for, the students it is
 * about and a level for each module. Built-in roles are never changed, names
 * are unique, and a written role does not change the role it holds itself.
 * School Admin only.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAdminApi(request);
  if (auth.response) return auth.response;

  const parsed = roleFormSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return jsonError(
      parsed.error.issues[0]?.message ??
        "Please check the details and try again.",
      422,
    );
  }
  if (parsed.data.id && (await holdsRole(auth.user, parsed.data.id))) {
    return jsonError("You cannot change the role you hold.", 403);
  }

  const id = await saveRole(parsed.data, auth.user);
  return jsonOk({ id }, parsed.data.id ? "Role saved" : "Role created");
});
