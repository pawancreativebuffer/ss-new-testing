import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { staffKidsSchema } from "@/features/assignments/schemas";
import {
  getStaffKids,
  setStaffKids,
} from "@/features/assignments/services/assignments.service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const BAD_ID =
  "We could not open that. Please go back to the list and try again.";
const NO_STAFF =
  "We could not find that staff member. It may have been removed.";

/**
 * GET /api/staff/assigned-students/{id} — the students assigned to a member of
 * staff by name (`id` is `teachers.id`). The School Admin's alone.
 */
export const GET = apiHandler(async (request: Request, { params }: Params) => {
  const auth = await authorizeAdminApi(request);
  if (auth.response) return auth.response;
  const teacherId = Number((await params).id);
  if (!Number.isInteger(teacherId)) return jsonError(BAD_ID, 400);
  const kids = await getStaffKids(teacherId);
  if (!kids) return jsonError(NO_STAFF, 404);
  return jsonOk(kids, "OK");
});

/**
 * POST /api/staff/assigned-students/{id} — set them. `kid_ids` is the whole
 * list and replaces the last; a student taken off is marked, not erased.
 */
export const POST = apiHandler(async (request: Request, { params }: Params) => {
  const auth = await authorizeAdminApi(request);
  if (auth.response) return auth.response;
  const teacherId = Number((await params).id);
  if (!Number.isInteger(teacherId)) return jsonError(BAD_ID, 400);
  const parsed = staffKidsSchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);
  const kids = await setStaffKids(teacherId, parsed.data.kid_ids, auth.user.id);
  if (!kids) return jsonError(NO_STAFF, 404);
  if (kids === "no-login")
    return jsonError(
      "This staff member has no login yet, so nobody can be assigned to them.",
      422,
    );
  return jsonOk(kids, "Assigned students saved");
});
