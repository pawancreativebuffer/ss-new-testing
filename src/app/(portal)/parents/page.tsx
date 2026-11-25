import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { ParentsTable } from "@/features/parents";

export const metadata: Metadata = buildMetadata({
  title: "Parents",
  path: ROUTES.schoolAdmin.parents,
  noIndex: true,
});

export default function ParentsPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Parents" description="Guardians linked to students." />
      <ParentsTable />
    </div>
  );
}
