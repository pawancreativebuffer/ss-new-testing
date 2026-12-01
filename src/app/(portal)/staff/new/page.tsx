import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/rbac/access";
import { PageHeader } from "@/shared/ui/page-header";
import { TeacherForm } from "@/features/teachers";
import { staffFormOptions } from "@/features/teachers/services/teachers.service";

export const metadata: Metadata = buildMetadata({
  title: "Add Staff",
  path: ROUTES.schoolAdmin.staffNew,
  noIndex: true,
});

export default async function NewStaffPage() {
  /* Adding staff is Admin on Staff list for a written role; Write only edits. */
  const user = await getCurrentUser();
  if (user?.role === ROLE.CUSTOM && !(await can(user, "staff", "admin"))) {
    redirect(ROUTES.schoolAdmin.staff);
  }
  const options = await staffFormOptions();
  return (
    <div className="space-y-4">
      <PageHeader
        title="Add staff"
        description="Create a new staff profile and login account."
        backHref={ROUTES.schoolAdmin.staff}
      />
      <TeacherForm mode="create" options={options} />
    </div>
  );
}
