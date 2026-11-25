import { authorizeAdminApi } from "@/server/auth/api-guard";
import { canReadStudentUser } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { approveAllNotesForStudent } from "@/features/notes/services/notes.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/note/approve-all/:studentUserId — approve every pending note for one
 * student.
 *
 * The id is the student's **user** id (`notes.note_attendee_user_id`), not the
 * kid id — the same thing the activity lists carry as `student_user_id`.
 *
 * Office only. Clearing a child's whole pending pile is the same decision as
 * clearing it one note at a time, taken faster — a teacher who could do it in
 * bulk would be approving their own writing wholesale.
 */
export const POST = apiHandler(
  async (
    request: Request,
    { params }: { params: Promise<{ studentUserId: string }> },
  ) => {
    const auth = await authorizeAdminApi(request, { module: "notes" });
    if (auth.response) return auth.response;

    const { studentUserId } = await params;
    const id = Number(studentUserId);
    if (!Number.isInteger(id) || id <= 0)
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        422,
      );

    /* The id here is the student's user id, so the child behind it still has
       to be one the caller may see — the office reaches every child, and this
       is what refuses an id that belongs to nobody. */
    if (!(await canReadStudentUser(auth.user, id, "notes")))
      return jsonError(
        "This student's records are open to their family and their own teachers only.",
        403,
      );

    await approveAllNotesForStudent(id, auth.user);
    return jsonOk({ student_user_id: id }, "All notes approved");
  },
);
