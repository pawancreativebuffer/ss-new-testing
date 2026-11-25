import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { getStudentPosts } from "@/features/media/services/media.service";

export const dynamic = "force-dynamic";

/** GET /api/media/get-student-media/{id} — a kid's gallery posts (legacy `getStudentMedia`). */
export const GET = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAnyApi(request, { module: "media" });
    if (auth.response) return auth.response;
    const user = auth.user;

    const { id } = await params;
    const kidId = Number(id);
    if (!Number.isInteger(kidId) || kidId <= 0)
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        422,
      );

    /* Whoever the child belongs to: the office, their teacher, their family.
       The service refuses anybody else — the gallery is the child's. */
    const data = await getStudentPosts(kidId, user);
    return jsonOk(data, "OK");
  },
);
