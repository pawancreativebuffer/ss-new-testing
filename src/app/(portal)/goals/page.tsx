import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { TasksTable } from "@/features/assessments";

export const metadata: Metadata = buildMetadata({
  title: "Goals",
  path: ROUTES.schoolAdmin.goals,
  noIndex: true,
});

export default function GoalsPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Goals"
        description="Assessment goals (tasks) grouped by type."
      />
      <TasksTable />
    </div>
  );
}
