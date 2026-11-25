import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { noteListQuerySchema } from "@/features/notes/schemas";
import { listNotes } from "@/features/notes/services/notes.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/note/list — role-scoped notes list (legacy `getNoteList`). Any authenticated user;
 * the service scopes teachers to their rooms and parents/kids to approved notes for their kids.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, { module: "notes" });
  if (auth.response) return auth.response;
  const user = auth.user;

  const parsed = noteListQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const result = await listNotes(parsed.data, user);
  return jsonOk(result, "OK");
});
