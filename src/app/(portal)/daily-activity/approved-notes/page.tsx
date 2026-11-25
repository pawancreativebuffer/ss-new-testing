import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { DailyActivityView } from "@/features/daily-activity";

export const metadata: Metadata = buildMetadata({
  title: "Approved Notes",
  path: ROUTES.schoolAdmin.dailyActivityApprovedNotes,
  noIndex: true,
});

/** Daily Activity's "Approved Notes" view. */
export default function ApprovedNotesPage() {
  return <DailyActivityView tab="approved-notes" />;
}
