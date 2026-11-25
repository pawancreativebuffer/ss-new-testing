import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import {
  WebsiteDonationsTable,
  websiteDonationTotal,
} from "@/features/fundraising";

export const metadata: Metadata = buildMetadata({
  title: "All Donators",
  path: ROUTES.schoolAdmin.fundraisingWebsite,
  noIndex: true,
});

export default async function WebsiteDonationsPage() {
  const total = await websiteDonationTotal();
  return (
    <div className="space-y-4">
      <PageHeader
        title="All Donators"
        description="Donations made through the public website."
      />
      <WebsiteDonationsTable total={total} />
    </div>
  );
}
