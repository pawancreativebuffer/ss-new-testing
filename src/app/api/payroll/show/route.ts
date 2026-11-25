import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { payrollDetailQuerySchema } from "@/features/payroll/schemas";
import { getPayrollDetail } from "@/features/payroll/services/payroll.service";

export const dynamic = "force-dynamic";

/** POST /api/payroll/show — a teacher-day's punches for `{ teacher_id, date }` (legacy `show`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: null });
  if (auth.response) return auth.response;

  const parsed = payrollDetailQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const rows = await getPayrollDetail(parsed.data, auth.user);
  return jsonOk(rows, "OK");
});
