import { OFFICE_ROLES, ROLE, type Role } from "@/config/constants";
import { authorizeSchoolApi } from "@/server/auth/api-guard";
import {
  apiHandler,
  fileOrKey,
  jsonError,
  jsonOk,
  validationError,
} from "@/server/http";
import { updatePayrollSchema } from "@/features/payroll/schemas";
import { updatePayrollDay } from "@/features/payroll/services/payroll.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/payroll/update — correct a teacher-day punch (legacy
 * `Api\PayrollController::updateAtteAndPayroll`, route
 * `POST /api/payroll/update-attendance-payroll`). Office only.
 *
 * `multipart/form-data`, the same fields `store` takes plus the `id` of the
 * punch being corrected. `sign` is required, as it is on create: a corrected
 * time is a declaration of its own, and must not be left standing on the
 * signature that was given for the time it replaces. The day's salary is
 * recomputed from the corrected times.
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
    return jsonError("Only a School Admin can update payroll.", 403);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("We could not read what was sent. Please try again.", 415);
  }

  const parsed = updatePayrollSchema.safeParse({
    id: form.get("id"),
    teacher_id: form.get("teacher_id"),
    date: form.get("date"),
    intime: form.get("intime"),
    outtime: form.get("outtime"),
    leavetype: form.get("leavetype"),
    remarks: form.get("remarks"),
  });
  if (!parsed.success) return validationError(parsed.error);

  const signFile = await fileOrKey(form, "sign");
  if (!signFile) return jsonError("A signature is required.", 422);

  const res = await updatePayrollDay(parsed.data, auth.user.id, signFile);
  if (!res.ok) {
    return jsonError(
      res.error,
      422,
      res.field ? { [res.field]: [res.error] } : undefined,
    );
  }
  return jsonOk({ id: res.id }, "Attendance updated successfully!");
});
