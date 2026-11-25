import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { studentStatusSchema } from "@/features/students/schemas";
import { setStudentStatus } from "@/features/students/services/students.service";

/*
 * The office only. Marking a child inactive takes them off the roster the whole
 * school works from, which is the same authority as enrolling them.
 */
/**
 * POST /api/students/status/:id — turn a student on or off.
 *
 * The same one-column change the roster's switch has always made on the web
 * (legacy `schoolManagement/kids/status-change`, and the dashboard's own row
 * toggle through `setStudentStatusAction`). Both of those are browser routes
 * behind a session, so the phone had no way to reach the thing it could already
 * filter by — this is that way, and it calls the very same service.
 *
 * Deliberately not part of `students/update`: that payload rewrites the whole
 * record and does not touch `status` at all, so a switch built on it would
 * either do nothing or risk the rest of the record for one number.
 */
export const POST = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAdminApi(request, { module: "students" });
    if (auth.response) return auth.response;

    const { id } = await params;
    const kidId = Number(id);
    if (!Number.isInteger(kidId))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    const parsed = studentStatusSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!parsed.success) {
      return jsonError(
        "Please check the details and try again.",
        422,
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      );
    }

    const ok = await setStudentStatus(kidId, parsed.data.status, auth.user.id);
    if (!ok)
      return jsonError(
        "We could not find that student. It may have been removed.",
        404,
      );
    return jsonOk(
      { id: kidId, status: parsed.data.status },
      parsed.data.status === 1
        ? "Student activated successfully"
        : "Student deactivated successfully",
    );
  },
);
