import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { payrollListQuerySchema } from "@/features/payroll/schemas";
import { listPayroll } from "@/features/payroll/services/payroll.service";

export const dynamic = "force-dynamic";

/** POST /api/payroll/list — paginated teacher-day payroll (legacy `index`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: null });
  if (auth.response) return auth.response;

  const parsed = payrollListQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const result = await listPayroll(parsed.data, auth.user);
  return jsonOk(result, "OK");
});
