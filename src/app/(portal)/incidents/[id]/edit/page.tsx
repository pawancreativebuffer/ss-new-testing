import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/rbac/access";
import { PageHeader } from "@/shared/ui/page-header";
import { IncidentForm } from "@/features/incidents";
import {
  canEditIncident,
  getIncident,
  incidentFormOptions,
} from "@/features/incidents/services/incidents.service";

export const metadata: Metadata = buildMetadata({
  title: "Edit Incident",
  path: ROUTES.schoolAdmin.incidents,
  noIndex: true,
});

export default async function EditIncidentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const incidentId = Number(id);
  if (!Number.isInteger(incidentId)) notFound();

  const user = await getCurrentUser();
  const [incident, options] = await Promise.all([
    getIncident(incidentId),
    incidentFormOptions(incidentId, user),
  ]);
  if (!incident) notFound();

  /* The form is for whoever may change the report — the same rule the save
     answers to — and Write on Incidents for a written role. */
  if (!user || !(await canEditIncident(incidentId, user))) notFound();
  if (user.role === ROLE.CUSTOM && !(await can(user, "incidents", "write"))) {
    notFound();
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Edit incident"
        description={incident.nature_of_injury}
        backHref={ROUTES.schoolAdmin.incidentDetail(incidentId)}
      />
      <IncidentForm
        mode="edit"
        incidentId={incident.id}
        initial={incident}
        options={options}
      />
    </div>
  );
}
