import { getBearerUser } from "@/server/auth/session";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { listMyChildren } from "@/features/attendance/services/student-check-in.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/attendance/my-children — the signed-in parent's children with today's session.
 *
 * The drop/pick screen needs this to know which action to offer: no session yet → Drop,
 * an open session → Pick, a closed one → done for today. "Today" is resolved on the server
 * in the attendance timezone, so a device in another timezone still sees the correct day.
 *
 * Plain Bearer auth — this is a parent surface, not a school-portal one. Staff
 * read it too, a written role included: it carries the school's geofence their
 * own check-in stands on, and a member of staff has no children here.
 */
export const GET = apiHandler(async (request: Request) => {
  const user = await getBearerUser(request, { writtenRole: true });
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);

  return jsonOk(await listMyChildren(user), "OK");
});
