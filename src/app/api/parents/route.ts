import { ROLE } from "@/config/constants";
import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { kidScopeFor } from "@/server/rbac/access";
import { roomKidIdsForTeacherUser } from "@/server/repositories/attendance.repository";
import { parentListQuerySchema } from "@/features/parents/schemas";
import { listParents } from "@/features/parents/services/parents.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/parents — paginated parents list (mirrors legacy `getParentsList`).
 *
 * The office reads every family. A teacher reads the families of the children
 * in their own rooms: the list carries names and phone numbers, and the whole
 * school's went to any teacher's token though the app never shows a teacher
 * this screen.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "parents" });
  if (auth.response) return auth.response;

  const parsed = parentListQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  /* A teacher reads the parents of their rooms' children; a written role,
     the parents of the children its role reaches — as the portal does. */
  const kidIds =
    auth.user.role === ROLE.TEACHER
      ? await roomKidIdsForTeacherUser(auth.user.id)
      : auth.user.role === ROLE.CUSTOM
        ? await kidScopeFor(auth.user, "parents")
        : undefined;
  const result = await listParents(parsed.data, kidIds);
  return jsonOk(result, "OK");
});
