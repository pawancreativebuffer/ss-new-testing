import { getBearerUser } from "@/server/auth/session";
import { apiHandler, jsonError, jsonOk, validationError } from "@/server/http";
import { studentCheckInSchema } from "@/features/attendance/schemas";
import { studentCheckIn } from "@/features/attendance/services/student-check-in.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/attendance/student-check-in — a parent drops off or picks up their child.
 *
 * Mirrors the legacy `AttendancesController@storeStudentAttandance`, with the rules moved
 * to the server: the time comes from the server clock in the attendance timezone (never the
 * device), and whether this is a drop or a pick is decided by looking for an open session —
 * the client cannot choose. GPS accuracy and the campus geofence are enforced here too, so
 * the app's own check is only a UI hint.
 *
 * Auth is a plain Bearer token (no school-portal role gate) because this is a parent action;
 * the caller must be a parent of the given student or the request is rejected with 403.
 */
export const POST = apiHandler(async (request: Request) => {
  const user = await getBearerUser(request);
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);

  const parsed = studentCheckInSchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success) return validationError(parsed.error);

  const result = await studentCheckIn(parsed.data, user);
  /*
   * The child is named in the answer.
   *
   * "Student picked up successfully" told a parent the one thing they already
   * knew and left out the only thing they were asking: which of their children
   * this was. Their name is what the family calls them, so it is what the
   * confirmation says.
   */
  const who = result.student_name?.trim() || "Student";
  return jsonOk(
    result,
    result.action === "drop"
      ? `${who} dropped off successfully.`
      : `${who} picked up successfully.`,
  );
});
