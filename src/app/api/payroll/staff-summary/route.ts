import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { payrollListQuerySchema } from "@/features/payroll/schemas";
import { listPayrollByStaff } from "@/features/payroll/services/payroll.service";

export const dynamic = "force-dynamic";

/** POST /api/payroll/staff-summary — one row per member of staff for the range. */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: null });
  if (auth.response) return auth.response;

  const parsed = payrollListQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  return jsonOk(await listPayrollByStaff(parsed.data, auth.user), "OK");
});
