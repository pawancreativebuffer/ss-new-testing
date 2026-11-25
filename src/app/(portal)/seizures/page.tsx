import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { SeizureStudentsTable } from "@/features/medical";

export const metadata: Metadata = buildMetadata({
  title: "Seizures",
  path: ROUTES.schoolAdmin.seizures,
  noIndex: true,
});

export default function SeizuresPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Seizures"
        description="Track seizure logs per student."
      />
      <SeizureStudentsTable />
    </div>
  );
}
