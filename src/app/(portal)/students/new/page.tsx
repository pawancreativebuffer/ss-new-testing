import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/rbac/access";
import { PageHeader } from "@/shared/ui/page-header";
import { StudentForm } from "@/features/students";
import { studentFormOptions } from "@/features/students/services/students.service";

export const metadata: Metadata = buildMetadata({
  title: "Add Student",
  path: ROUTES.schoolAdmin.studentNew,
  noIndex: true,
});

export default async function NewStudentPage() {
  /* Enrolling is Admin on Students for a written role. The built-in roles are
     turned away by the proxy before they get here. */
  const user = await getCurrentUser();
  if (user?.role === ROLE.CUSTOM && !(await can(user, "students", "admin"))) {
    redirect(ROUTES.schoolAdmin.students);
  }
  const options = await studentFormOptions();
  return (
    <div className="space-y-4">
      <PageHeader
        title="Add student"
        description="Create a new student profile across the onboarding tabs."
        backHref={ROUTES.schoolAdmin.students}
      />
      <StudentForm mode="create" options={options} />
    </div>
  );
}
