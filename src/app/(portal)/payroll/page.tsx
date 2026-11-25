import type { Metadata } from "next";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/rbac/access";
import { PageHeader } from "@/shared/ui/page-header";
import { MyPayrollCalendar, PayrollTable } from "@/features/payroll";

export const metadata: Metadata = buildMetadata({
  title: "Payroll",
  path: ROUTES.schoolAdmin.payroll,
  noIndex: true,
});

export default async function PayrollPage() {
  /*
   * A teacher reads their own month; the office reads the school's days.
   *
   * Same data, two questions. The office is looking at forty people and needs a
   * table; a person looking at their own days is asking about a month, and gets
   * the calendar the phone gives them — the day opening underneath with its
   * punches and what they came to.
   */
  const user = await getCurrentUser();
  /* A written role without Read on Payroll sees its own days, as a teacher
     does. */
  const isTeacher =
    user?.role === ROLE.TEACHER ||
    (user?.role === ROLE.CUSTOM && !(await can(user, "payroll", "read")));

  return (
    <div className="space-y-4">
      <PageHeader
        title={isTeacher ? "My Attendance" : "Payroll"}
        description={
          isTeacher
            ? "Your month — the days you worked, the hours and the pay."
            : "Attendance-derived staff pay — regular and overtime per staff-day."
        }
      />
      {isTeacher ? <MyPayrollCalendar /> : <PayrollTable />}
    </div>
  );
}
