import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { CampaignsView } from "@/features/campaigns";

export const metadata: Metadata = buildMetadata({
  title: "Campaigns",
  path: ROUTES.schoolAdmin.campaigns,
  noIndex: true,
});

/**
 * Campaigns — one thing the school wants to say, and everyone it should reach.
 *
 * The phone app has the screen and no backend behind it: a campaign is written,
 * aimed at a family, a room or the whole school, and nothing is sent. The
 * portal carries the same entry so the two maps match, and says plainly that it
 * is unfinished rather than letting somebody write to three hundred families
 * and find out afterwards.
 */
export default async function CampaignsPage() {
  const user = await getCurrentUser();
  if (!user) redirect(ROUTES.auth.login);

  return <CampaignsView />;
}
