/**
 * GET /api/payroll/export — payroll/attendance Excel export (legacy `TeacherAttendanceExport`).
 * Columns: Name · Date · Shift · Check In · In Status · Check Out · Out Status · Total Hours ·
 * OverTime · [Total Salary · OverTime Salary — office only] · Status. Honours the same
 * filters as the table (teacher_id, from/to date, timestatus).
 *
 * Accepts a web session cookie (portal "Export Excel" link) or a Bearer token (mobile API).
 */
import {
  OFFICE_ROLES,
  ROLE,
  SCHOOL_PORTAL_ROLES,
  type Role,
} from "@/config/constants";
import { getBearerUser, getCurrentUser } from "@/server/auth/session";
import { buildSheet, XLSX_CONTENT_TYPE, type Cell } from "@/server/excel";
import { jsonError } from "@/server/http";
import { can } from "@/server/rbac/access";
import { payrollListQuerySchema } from "@/features/payroll/schemas";
import { listPayroll } from "@/features/payroll/services/payroll.service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user =
    (await getCurrentUser()) ??
    (await getBearerUser(request, { writtenRole: true }));
  if (
    !user ||
    (user.role !== ROLE.CUSTOM &&
      !SCHOOL_PORTAL_ROLES.includes(user.role as Role))
  ) {
    return jsonError("Your session has expired. Please sign in again.", 401);
  }

  const url = new URL(request.url);
  const parsed = payrollListQuerySchema.safeParse(
    Object.fromEntries(url.searchParams),
  );
  if (!parsed.success)
    return jsonError(
      "We could not read that request. Please go back and try again.",
      422,
    );

  const { items } = await listPayroll(
    { ...parsed.data, page: 1, pageSize: 5000 },
    user,
  );

  const isAdmin =
    OFFICE_ROLES.includes(user.role as Role) ||
    (user.role === ROLE.CUSTOM && (await can(user, "payroll", "read")));
  const headers = [
    "Name",
    "Date",
    "Shift",
    "Check In",
    "In Status",
    "Check Out",
    "Out Status",
    "Total Hours",
    "OverTime",
    ...(isAdmin ? ["Total Salary", "OverTime Salary"] : []),
    "Status",
  ];
  const rows: Cell[][] = items.map((p) => [
    p.teacher_name ?? "N/A",
    p.date_raw,
    p.shift ?? "",
    p.checkin ?? "N/A",
    p.instatus_detail,
    p.checkout ?? "N/A",
    p.outstatus_detail,
    p.totalhours,
    p.overtime,
    ...(isAdmin
      ? [`$${p.today_salary.toFixed(2)}`, `$${p.overtime_salary.toFixed(2)}`]
      : []),
    p.timestatus,
  ]);

  const xlsx = await buildSheet({ sheetName: "Payroll", headers, rows });
  return new Response(xlsx as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": XLSX_CONTENT_TYPE,
      "Content-Disposition": 'attachment; filename="payroll.xlsx"',
    },
  });
}
