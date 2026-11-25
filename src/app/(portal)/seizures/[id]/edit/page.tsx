import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { canReadKid } from "@/server/auth/kid-access";
import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/rbac/access";
import { PageHeader } from "@/shared/ui/page-header";
import { SeizureForm } from "@/features/medical";
import {
  getSeizure,
  studentOptions,
} from "@/features/medical/services/seizures.service";

export const metadata: Metadata = buildMetadata({
  title: "Edit Seizure",
  path: ROUTES.schoolAdmin.seizures,
  noIndex: true,
});

export default async function EditSeizurePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const seizureId = Number(id);
  if (!Number.isInteger(seizureId)) notFound();

  const user = await getCurrentUser();
  if (!user) notFound();
  const [seizure, students] = await Promise.all([
    getSeizure(seizureId),
    studentOptions(user),
  ]);
  if (!seizure) notFound();
  /* Changing a log is for whoever may log for that child — Write on Seizures
     for a written role. */
  if (
    seizure.kid_id == null ||
    !(await canReadKid(user, seizure.kid_id, "seizures")) ||
    (user.role === ROLE.CUSTOM && !(await can(user, "seizures", "write")))
  ) {
    notFound();
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Edit seizure log"
        description="Update the seizure log."
        backHref={ROUTES.schoolAdmin.seizures}
      />
      <SeizureForm
        mode="edit"
        seizureId={seizure.id}
        initial={seizure}
        students={students}
      />
    </div>
  );
}
