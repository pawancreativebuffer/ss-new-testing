import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { CandidatesTable } from "@/features/vacancies";

export const metadata: Metadata = buildMetadata({
  title: "Candidates",
  path: ROUTES.schoolAdmin.candidates,
  noIndex: true,
});

export default function CandidatesPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Candidates"
        description="All job applications across postings."
      />
      <CandidatesTable />
    </div>
  );
}
