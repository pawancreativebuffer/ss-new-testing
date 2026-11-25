import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { kidStaffSchema } from "@/features/assignments/schemas";
import {
  getKidStaff,
  setKidStaff,
} from "@/features/assignments/services/assignments.service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const BAD_ID =
  "We could not open that. Please go back to the list and try again.";
const NO_STUDENT = "We could not find that student. It may have been removed.";

/**
 * GET /api/students/assigned-staff/{id} — the staff assigned to a student by
 * name, beside their room. The School Admin's alone, like the roles they feed.
 */
export const GET = apiHandler(async (request: Request, { params }: Params) => {
  const auth = await authorizeAdminApi(request);
  if (auth.response) return auth.response;
  const kidId = Number((await params).id);
  if (!Number.isInteger(kidId)) return jsonError(BAD_ID, 400);
  return jsonOk(await getKidStaff(kidId), "OK");
});

/**
 * POST /api/students/assigned-staff/{id} — set them. `teacher_ids` is the whole
 * list and replaces the last; a member of staff taken off is marked, not erased.
 */
export const POST = apiHandler(async (request: Request, { params }: Params) => {
  const auth = await authorizeAdminApi(request);
  if (auth.response) return auth.response;
  const kidId = Number((await params).id);
  if (!Number.isInteger(kidId)) return jsonError(BAD_ID, 400);
  const parsed = kidStaffSchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);
  const staff = await setKidStaff(kidId, parsed.data.teacher_ids, auth.user.id);
  if (!staff) return jsonError(NO_STUDENT, 404);
  return jsonOk(staff, "Assigned staff saved");
});
