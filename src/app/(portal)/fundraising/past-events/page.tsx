import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { EventsTable } from "@/features/fundraising";

export const metadata: Metadata = buildMetadata({
  title: "Past Events",
  path: ROUTES.schoolAdmin.fundraisingPastEvents,
  noIndex: true,
});

export default function PastEventsPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Past Events"
        description="Deactivated events. Reactivate one to make it live again."
      />
      <EventsTable variant="past" />
    </div>
  );
}
