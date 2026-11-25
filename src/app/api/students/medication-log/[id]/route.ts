import { authorizeKidApi } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { getMedicationLogs } from "@/features/medical/services/medical.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/students/medication-log/:id — a kid's medication logs. Triggers today's (or
 * `?date=`) auto-generation first, excludes weekends, joins `teacher_name`, id DESC
 * (mirrors legacy API `medicationLog`).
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
    const auth = await authorizeKidApi(request, kidId, "student_health");
    if (auth.response) return auth.response;

    const date = new URL(request.url).searchParams.get("date") ?? undefined;
    const data = await getMedicationLogs(kidId, date);
    return jsonOk(data, "OK");
  },
);
