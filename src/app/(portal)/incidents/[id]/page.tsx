import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { PageHeader } from "@/shared/ui/page-header";
import { IncidentDetailView } from "@/features/incidents";
import {
  canEditIncident,
  canReadIncident,
  getIncident,
} from "@/features/incidents/services/incidents.service";

export const metadata: Metadata = buildMetadata({
  title: "Incident",
  path: ROUTES.schoolAdmin.incidents,
  noIndex: true,
});

export default async function IncidentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const incidentId = Number(id);
  if (!Number.isInteger(incidentId)) notFound();

  const incident = await getIncident(incidentId);
  if (!incident) notFound();

  /*
   * The page asks the question the app's own detail route asks.
   *
   * It asked nothing, so any member of staff could open any report by its
   * number — another room's unapproved one included. A report opens for whoever
   * may read it, or may change it: a teacher signs and edits a pending report
   * about a child in their rooms that they do not otherwise read.
   */
  const user = await getCurrentUser();
  if (
    !user ||
    !(
      (await canReadIncident(incident, user)) ||
      (await canEditIncident(incidentId, user))
    )
  ) {
    notFound();
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={incident.nature_of_injury}
        description={`Reported by ${incident.teacher_name ?? "—"}`}
        backHref={ROUTES.schoolAdmin.incidents}
      />
      <IncidentDetailView incident={incident} />
    </div>
  );
}
