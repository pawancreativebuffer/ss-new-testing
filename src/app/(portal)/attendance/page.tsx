import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { AttendanceView } from "@/features/attendance";

export const metadata: Metadata = buildMetadata({
  title: "Attendance",
  path: ROUTES.schoolAdmin.attendance,
  noIndex: true,
});

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Attendance"
        description="Student and staff check-in / check-out, monthly summaries, and absences."
      />
      <AttendanceView initialTab={tab} />
    </div>
  );
}
