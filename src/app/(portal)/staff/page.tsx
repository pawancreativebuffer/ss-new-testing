import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { TeachersTable } from "@/features/teachers";

export const metadata: Metadata = buildMetadata({
  title: "Staff",
  path: ROUTES.schoolAdmin.staff,
  noIndex: true,
});

export default function StaffPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Staff" description="Manage staff profiles." />
      <TeachersTable />
    </div>
  );
}
