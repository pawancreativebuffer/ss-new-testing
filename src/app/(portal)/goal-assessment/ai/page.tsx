import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Sparkles } from "lucide-react";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { EmptyState } from "@/shared/ui/empty-state";
import { PageHeader } from "@/shared/ui/page-header";
import { UnderDevelopment } from "@/shared/ui/under-development";

export const metadata: Metadata = buildMetadata({
  title: "AI Assessment",
  path: ROUTES.schoolAdmin.goalAi,
  noIndex: true,
});

/**
 * The speech-therapy score card, built from a week's recordings.
 *
 * The phone app has the screen and nothing behind it; this is its twin, so the
 * office finds the same thing in the same place on either device.
 */
export default async function GoalAiPage() {
  const user = await getCurrentUser();
  if (!user) redirect(ROUTES.auth.login);
  /* The office — or a written role, which the proxy has already let in on its
     level for Assessments. Sending that role away from here as well tripped
     the router's hook check on the way to the dashboard. */
  if (user.role !== ROLE.SCHOOL_ADMIN && user.role !== ROLE.CUSTOM) {
    redirect(ROUTES.schoolAdmin.dashboard);
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="AI Assessment"
        description="A week's speech recordings, scored."
      />
      <UnderDevelopment />
      <EmptyState
        icon={Sparkles}
        title="Nothing to score yet"
        description="Recordings and the scoring behind them are still being built. The card will appear here for the child you choose."
      />
    </div>
  );
}
