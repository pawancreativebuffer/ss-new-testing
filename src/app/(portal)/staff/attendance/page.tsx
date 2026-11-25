import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { StaffAttendanceView } from "@/features/attendance";

export const metadata: Metadata = buildMetadata({
  title: "Staff Attendance",
  path: ROUTES.schoolAdmin.staffAttendance,
  noIndex: true,
});

/**
 * The staff register — the children's, read of the people who work here.
 *
 * A tab of Staff Management rather than a page of its own section: it is about
 * the staff, and the office reads it beside the list of them.
 */
export default async function StaffAttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const { view } = await searchParams;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Staff Attendance"
        description="Who signed in, who never came, and a month at a time."
      />
      <StaffAttendanceView initialView={view} />
    </div>
  );
}
