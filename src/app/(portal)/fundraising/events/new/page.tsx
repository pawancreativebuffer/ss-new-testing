import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { EventForm } from "@/features/fundraising";

export const metadata: Metadata = buildMetadata({
  title: "Create Event",
  path: ROUTES.schoolAdmin.fundraisingEventNew,
  noIndex: true,
});

export default function CreateEventPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Create Event"
        description="Set up a new fundraising event."
        backHref={ROUTES.schoolAdmin.fundraising}
      />
      <EventForm mode="create" />
    </div>
  );
}
