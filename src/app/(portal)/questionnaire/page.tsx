import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { QuestionsTable } from "@/features/questionnaires";

export const metadata: Metadata = buildMetadata({
  title: "Questionnaire",
  path: ROUTES.schoolAdmin.questionnaire,
  noIndex: true,
});

export default function QuestionnairePage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Questionnaire"
        description="Manage questionnaire questions."
      />
      <QuestionsTable />
    </div>
  );
}
