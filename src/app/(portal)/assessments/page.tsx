import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { AssessmentStudentsTable } from "@/features/assessments";

export const metadata: Metadata = buildMetadata({
  title: "Assessments",
  path: ROUTES.schoolAdmin.assessments,
  noIndex: true,
});

export default function AssessmentsPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Assessments"
        description="Student assessment results by half-year period."
      />
      <AssessmentStudentsTable />
    </div>
  );
}
