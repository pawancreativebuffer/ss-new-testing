import { OFFICE_ROLES, ROLE, type Role } from "@/config/constants";
import { authorizeSchoolApi } from "@/server/auth/api-guard";
import {
  apiHandler,
  fileOrKey,
  jsonError,
  jsonOk,
  validationError,
} from "@/server/http";
import { storePayrollSchema } from "@/features/payroll/schemas";
import { storePayrollDay } from "@/features/payroll/services/payroll.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/payroll/store — add a teacher-day attendance punch + salary (legacy
 * `Api\PayrollController::storeAtteAndPayroll`, route `POST /api/payroll/create`).
 * Office only. Accepts `multipart/form-data`: `teacher_id`, `date`, `intime`,
 * optional `outtime` / `leavetype` / `remarks`, plus a required `sign` image file.
 * Validates out > in and non-overlap with the day's existing punches, then persists
 * the attendance row and recomputes the `salaries` row.
 */
export const POST = apiHandler(async (request: Request) => {
  /* Adding an entry is Admin on Payroll for a written role; Write only edits. */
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
    return jsonError("Only a School Admin can add payroll.", 403);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("We could not read what was sent. Please try again.", 415);
  }

  const parsed = storePayrollSchema.safeParse({
    teacher_id: form.get("teacher_id"),
    date: form.get("date"),
    intime: form.get("intime"),
    outtime: form.get("outtime"),
    leavetype: form.get("leavetype"),
    remarks: form.get("remarks"),
  });
  if (!parsed.success) return validationError(parsed.error);

  const sign = await fileOrKey(form, "sign");
  if (!sign) {
    return jsonError("A signature is required.", 422, {
      sign: ["A signature is required."],
    });
  }

  const res = await storePayrollDay(parsed.data, auth.user.id, sign);
  if (!res.ok) {
    return jsonError(
      res.error,
      422,
      res.field ? { [res.field]: [res.error] } : undefined,
    );
  }
  return jsonOk({ id: res.id }, "Attendance marked successfully!");
});
