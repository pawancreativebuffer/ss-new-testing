import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { VacanciesTable } from "@/features/vacancies";

export const metadata: Metadata = buildMetadata({
  title: "Jobs",
  path: ROUTES.schoolAdmin.jobs,
  noIndex: true,
});

export default function JobsPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Jobs"
        description="Manage open positions and review applicants."
      />
      <VacanciesTable />
    </div>
  );
}
