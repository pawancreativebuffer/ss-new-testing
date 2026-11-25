import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { DailyActivityView } from "@/features/daily-activity";

export const metadata: Metadata = buildMetadata({
  title: "Daily Activity",
  path: ROUTES.schoolAdmin.dailyActivity,
  noIndex: true,
});

export default function DailyActivityPage() {
  return <DailyActivityView />;
}
