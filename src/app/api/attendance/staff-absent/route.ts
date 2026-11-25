import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { staffDayQuerySchema } from "@/features/attendance/schemas";
import { listStaffAbsent } from "@/features/attendance/services/staff-attendance.service";

export const dynamic = "force-dynamic";

/** POST /api/attendance/staff-absent — staff with no session on a date, once its cutoff has passed. */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "staff_attendance",
  });
  if (auth.response) return auth.response;

  const parsed = staffDayQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  return jsonOk(await listStaffAbsent(parsed.data), "OK");
});
