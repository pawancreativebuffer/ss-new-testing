import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { GoalSetupView } from "@/features/goals/components/goal-setup-view";

export const metadata: Metadata = buildMetadata({
  title: "Goal Setup",
  path: ROUTES.schoolAdmin.goalSetup,
  noIndex: true,
});

/** The goals the school writes once, and the year the report is read in. */
export default function GoalSetupPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Goal Setup"
        description="Write a goal once and give it to as many students as you like."
      />
      <GoalSetupView />
    </div>
  );
}
