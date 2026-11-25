import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { DailyActivityView } from "@/features/daily-activity";

export const metadata: Metadata = buildMetadata({
  title: "Pending Media",
  path: ROUTES.schoolAdmin.dailyActivityMedia,
  noIndex: true,
});

/** Daily Activity's "Pending Media" view. */
export default function PendingMediaPage() {
  return <DailyActivityView tab="media" />;
}
