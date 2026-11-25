import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { DailyActivityView } from "@/features/daily-activity";

export const metadata: Metadata = buildMetadata({
  title: "Pending Notes",
  path: ROUTES.schoolAdmin.dailyActivityNotes,
  noIndex: true,
});

/** Daily Activity's "Pending Notes" view. */
export default function PendingNotesPage() {
  return <DailyActivityView tab="notes" />;
}
