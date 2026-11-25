import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/rbac/access";
import { PageHeader } from "@/shared/ui/page-header";
import { SeizureForm } from "@/features/medical";
import { studentOptions } from "@/features/medical/services/seizures.service";

export const metadata: Metadata = buildMetadata({
  title: "Add Seizure",
  path: ROUTES.schoolAdmin.seizureNew,
  noIndex: true,
});

export default async function NewSeizurePage({
  searchParams,
}: {
  searchParams: Promise<{ kid?: string }>;
}) {
  const { kid } = await searchParams;
  const presetKidId = kid && Number.isInteger(Number(kid)) ? Number(kid) : null;
  /* Logging is Write on Seizures for a written role. */
  const user = await getCurrentUser();
  if (!user) redirect(ROUTES.auth.login);
  if (user.role === ROLE.CUSTOM && !(await can(user, "seizures", "write"))) {
    redirect(ROUTES.schoolAdmin.seizures);
  }
  const students = await studentOptions(user);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Add seizure log"
        description="Log a new seizure event."
        backHref={ROUTES.schoolAdmin.seizures}
      />
      <SeizureForm
        mode="create"
        presetKidId={presetKidId}
        students={students}
      />
    </div>
  );
}
