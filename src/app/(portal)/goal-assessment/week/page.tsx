import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { WeekSheetView } from "@/features/goals/components/week-sheet-view";
import { YearSetupNotice } from "@/features/goals/components/year-setup-notice";

export const metadata: Metadata = buildMetadata({
  title: "Weekly Sheet",
  path: ROUTES.schoolAdmin.goalWeek,
  noIndex: true,
});

/** A child's week — every goal on one page, the way the paper packet reads. */
export default function WeeklySheetPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Weekly Sheet"
        description="A child's week: every goal, Monday to Friday, IXL last."
      />
      <YearSetupNotice />
      <WeekSheetView />
    </div>
  );
}
