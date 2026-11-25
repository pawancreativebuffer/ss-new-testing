import type { Metadata } from "next";

import { ROLE, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { PageHeader } from "@/shared/ui/page-header";
import { AssessmentsView } from "@/features/goals/components/assessments-view";
import { YearSetupNotice } from "@/features/goals/components/year-setup-notice";

export const metadata: Metadata = buildMetadata({
  title: "Assessments",
  path: ROUTES.schoolAdmin.goalAssessment,
  noIndex: true,
});

/** The packets a school has written — one row each, the goals inside them. */
export default async function AssessmentsPage() {
  const user = await getCurrentUser();
  const role = (user?.role ?? ROLE.TEACHER) as Role;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Assessments"
        description="Every student's assessments for the year, quarter by quarter — open one to change it, or a goal to see every answer."
      />
      <YearSetupNotice />
      <AssessmentsView role={role} />
    </div>
  );
}
