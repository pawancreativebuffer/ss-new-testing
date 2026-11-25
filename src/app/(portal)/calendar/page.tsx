import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { CalendarsTable } from "@/features/calendar";

export const metadata: Metadata = buildMetadata({
  title: "School Calendar",
  path: ROUTES.schoolAdmin.calendar,
  noIndex: true,
});

export default function CalendarPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="School Calendar"
        description="Academic-year calendars with special days and closures."
      />
      <CalendarsTable />
    </div>
  );
}
