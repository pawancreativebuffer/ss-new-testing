import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { getNote } from "@/features/notes/services/notes.service";

export const dynamic = "force-dynamic";

/** GET /api/note/show/{id} — a single note with sender/receiver details (legacy `noteDetail`). */
export const GET = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAnyApi(request, { module: "notes" });
    if (auth.response) return auth.response;
    const user = auth.user;

    const { id } = await params;
    const noteId = Number(id);
    if (!Number.isInteger(noteId) || noteId <= 0) {
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        422,
      );
    }

    const note = await getNote(noteId, user);
    if (!note)
      return jsonError(
        "We could not find that note. It may have been removed.",
        404,
      );
    return jsonOk(note, "OK");
  },
);
