import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { EventsTable } from "@/features/fundraising";

export const metadata: Metadata = buildMetadata({
  title: "Live Events",
  path: ROUTES.schoolAdmin.fundraisingLiveEvents,
  noIndex: true,
});

export default function LiveEventsPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Live Events"
        description="Active fundraising events accepting tickets, sponsorships and donations."
      />
      <EventsTable variant="live" />
    </div>
  );
}
