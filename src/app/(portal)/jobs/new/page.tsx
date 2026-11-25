import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { VacancyForm } from "@/features/vacancies";

export const metadata: Metadata = buildMetadata({
  title: "Post a Job",
  path: ROUTES.schoolAdmin.jobNew,
  noIndex: true,
});

export default function NewJobPage() {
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
