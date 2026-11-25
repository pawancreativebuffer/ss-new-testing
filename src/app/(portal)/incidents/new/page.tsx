import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { PageHeader } from "@/shared/ui/page-header";
import { IncidentForm } from "@/features/incidents";
import { incidentFormOptions } from "@/features/incidents/services/incidents.service";

export const metadata: Metadata = buildMetadata({
  title: "Report Incident",
  path: ROUTES.schoolAdmin.incidentNew,
  noIndex: true,
});

export default async function NewIncidentPage({
  searchParams,
}: {
  searchParams: Promise<{ student?: string }>;
}) {
  const { student } = await searchParams;
  const presetStudentId = Number(student);
  const options = await incidentFormOptions(undefined, await getCurrentUser());
  return (
    <div className="space-y-4">
      <PageHeader
        title="Report incident"
        description="Record a new injury report."
        backHref={ROUTES.schoolAdmin.incidents}
      />
      <IncidentForm
        mode="create"
        options={options}
        presetStudentId={
          Number.isInteger(presetStudentId) && presetStudentId > 0
            ? presetStudentId
            : undefined
        }
      />
    </div>
  );
}
