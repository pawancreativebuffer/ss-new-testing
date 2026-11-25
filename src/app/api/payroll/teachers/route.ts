import { ROLE } from "@/config/constants";
import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk } from "@/server/http";
import { can } from "@/server/rbac/access";
import { listTeacherOptions } from "@/features/payroll/services/payroll.service";

export const dynamic = "force-dynamic";

/** GET /api/payroll/teachers — teacher id+name options for the payroll filter. */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: null });
  if (auth.response) return auth.response;

  /* A written role reads the staff list behind the filter with Read on
     Payroll; without it, its own pay needs no list. */
  if (
    auth.user.role === ROLE.CUSTOM &&
    !(await can(auth.user, "payroll", "read"))
  ) {
    return jsonOk([], "OK");
  }
  const options = await listTeacherOptions();
  return jsonOk(options, "OK");
});
