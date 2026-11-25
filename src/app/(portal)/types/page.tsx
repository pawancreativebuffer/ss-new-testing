import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { SkillsTable } from "@/features/assessments";

export const metadata: Metadata = buildMetadata({
  title: "Types",
  path: ROUTES.schoolAdmin.skills,
  noIndex: true,
});

export default function TypesPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Types"
        description="Skill types grouping assessment goals."
      />
      <SkillsTable />
    </div>
  );
}
