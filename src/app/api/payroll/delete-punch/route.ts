import { OFFICE_ROLES, ROLE, type Role } from "@/config/constants";
import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { deletePayrollPunchSchema } from "@/features/payroll/schemas";
import { deletePayrollPunch } from "@/features/payroll/services/payroll.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/payroll/delete-punch — remove one check-in/out out of a day
 * (legacy `delete-attendance-log`). Office only.
 *
 * The sibling `delete` takes the whole day. This one is for the day that is
 * right apart from a single wrong entry. Soft, and the day's pay is recomputed
 * from what is left.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "payroll",
    needed: "write",
  });
  if (auth.response) return auth.response;
  /* A written role has passed with Write on Payroll above. */
  if (
    auth.user.role !== ROLE.CUSTOM &&
    !OFFICE_ROLES.includes(auth.user.role as Role)
  ) {
    return jsonError("Only a School Admin can delete attendance punches.", 403);
  }

  const body = await request.json().catch(() => null);
  const parsed = deletePayrollPunchSchema.safeParse(body);
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const res = await deletePayrollPunch(parsed.data.id, auth.user.id);
  if (!res.ok)
    return jsonError(
      "We could not find that attendance record. It may have been removed.",
      404,
    );
  return jsonOk(null, "Attendance deleted successfully!");
});
