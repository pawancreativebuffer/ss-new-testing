import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/rbac/access";
import { PageHeader } from "@/shared/ui/page-header";
import { VacancyForm } from "@/features/vacancies";

export const metadata: Metadata = buildMetadata({
  title: "Post a Job",
  path: ROUTES.schoolAdmin.jobNew,
  noIndex: true,
});

export default async function NewJobPage() {
  /* Creating is Admin for a written role; Write only edits. */
  const user = await getCurrentUser();
  if (user?.role === ROLE.CUSTOM && !(await can(user, "jobs", "admin"))) {
    redirect(ROUTES.schoolAdmin.jobs);
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Post a Job"
        description="Create a new job posting."
        backHref={ROUTES.schoolAdmin.jobs}
      />
      <VacancyForm mode="create" />
    </div>
  );
}
