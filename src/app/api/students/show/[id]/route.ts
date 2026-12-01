import { authorizeKidApi } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { careFor } from "@/features/students/services/care-access";
import { familyFor } from "@/features/students/services/family-access";
import { getStudent } from "@/features/students/services/students.service";

export const dynamic = "force-dynamic";

/** GET /api/students/show/:id — full student detail (mirrors legacy `studentShow`). */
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
    const auth = await authorizeKidApi(request, kidId, "students");
    if (auth.response) return auth.response;

    const student = await getStudent(kidId);
    if (!student)
      return jsonError(
        "We could not find that student. It may have been removed.",
        404,
      );
    return jsonOk(
      await familyFor(auth.user, await careFor(auth.user, student)),
      "OK",
    );
  },
);
