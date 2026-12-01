import { OFFICE_ROLES, ROLE, type Role } from "@/config/constants";
import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { deletePayrollDaySchema } from "@/features/payroll/schemas";
import { deletePayrollDay } from "@/features/payroll/services/payroll.service";

/**
 * POST /api/payroll/delete — cascade-delete a teacher-day's attendance + salary
 * (legacy `deleteAtteAndPayroll`). Office only.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "payroll",
    needed: "admin",
  });
  if (auth.response) return auth.response;
  /* A written role has passed with Admin on Payroll above. */
  if (
    auth.user.role !== ROLE.CUSTOM &&
    !OFFICE_ROLES.includes(auth.user.role as Role)
  ) {
    return jsonError("Only a School Admin can delete payroll.", 403);
  }

  const body = await request.json().catch(() => null);
  const parsed = deletePayrollDaySchema.safeParse(body);
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  await deletePayrollDay(
    parsed.data.teacher_id,
    parsed.data.date,
    auth.user.id,
  );
  return jsonOk(null, "Attendance deleted successfully!");
});
