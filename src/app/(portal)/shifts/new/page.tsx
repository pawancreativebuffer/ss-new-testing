import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { ShiftForm } from "@/features/shifts";

export const metadata: Metadata = buildMetadata({
  title: "Add Shift",
  path: ROUTES.schoolAdmin.shiftNew,
  noIndex: true,
});

export default function NewShiftPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Add shift"
        description="Create a new staff shift."
        backHref={ROUTES.schoolAdmin.shifts}
      />
      <ShiftForm mode="create" />
    </div>
  );
}
