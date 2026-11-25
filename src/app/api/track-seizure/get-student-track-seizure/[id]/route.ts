import { authorizeKidApi } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { seizuresByStudent } from "@/features/medical/services/seizures.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/track-seizure/get-student-track-seizure/:id — all seizure logs for a kid, id
 * DESC, eager kid + user (mirrors legacy API `getTrackSeizureAsPerStudent`).
 */
export const GET = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params;
    const kidId = Number(id);
    if (!Number.isInteger(kidId))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    /* Whoever the child belongs to: the office, their teacher, their family. */
    const auth = await authorizeKidApi(request, kidId, "seizures");
    if (auth.response) return auth.response;

    const data = await seizuresByStudent(kidId);
    return jsonOk(data, "OK");
  },
);
