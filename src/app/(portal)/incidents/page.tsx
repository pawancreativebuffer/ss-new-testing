import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { PageHeader } from "@/shared/ui/page-header";
import { IncidentsTable } from "@/features/incidents";
import { incidentFormOptions } from "@/features/incidents/services/incidents.service";

export const metadata: Metadata = buildMetadata({
  title: "Incidents",
  path: ROUTES.schoolAdmin.incidents,
  noIndex: true,
});

export default async function IncidentsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const options = await incidentFormOptions(undefined, await getCurrentUser());
  /* `?status=0` — the dashboard's Incidents block links here with the pile it
     was counting, so the list opens on the same question. */
  const { status } = await searchParams;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Incidents"
        description="Injury reports and the e-signature approval workflow."
      />
      <IncidentsTable options={options} openOn={status} />
    </div>
  );
}
