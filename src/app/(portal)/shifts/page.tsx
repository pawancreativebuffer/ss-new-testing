import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { ShiftsTable } from "@/features/shifts";

export const metadata: Metadata = buildMetadata({
  title: "Shifts",
  path: ROUTES.schoolAdmin.shifts,
  noIndex: true,
});

export default function ShiftsPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Shifts"
        description="Staff shift schedules and assignments."
      />
      <ShiftsTable />
    </div>
  );
}
