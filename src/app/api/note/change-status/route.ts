import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { noteChangeStatusSchema } from "@/features/notes/schemas";
import { changeStatus } from "@/features/notes/services/notes.service";

/**
 * POST /api/note/change-status — approve (1) or reject (2 + reason) a note (legacy
 * `changeStatus`).
 *
 * The office's decision, so the office's door. This route asked only for a
 * token: any signed-in account — a teacher, a parent — could approve a note
 * about any child, including a teacher's own. The app only ever draws the two
 * buttons for the office, and now the route agrees with it.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAdminApi(request, { module: "notes" });
  if (auth.response) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = noteChangeStatusSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const ok = await changeStatus(parsed.data, auth.user);
  if (!ok)
    return jsonError(
      "We could not find that note. It may have been removed.",
      404,
    );
  const verb = parsed.data.status === 2 ? "rejected" : "approved";
  return jsonOk(null, `Note ${verb} request has been submitted successfully.`);
});
