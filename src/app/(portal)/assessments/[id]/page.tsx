import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { AssessmentDetailView } from "@/features/assessments";

export const metadata: Metadata = buildMetadata({
  title: "Student Assessment",
  noIndex: true,
});

export default async function AssessmentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Student Assessment"
        description="Goals, results and summary notes."
        backHref={ROUTES.schoolAdmin.assessments}
      />
      <AssessmentDetailView kidId={Number(id)} />
    </div>
  );
}
