import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { MyAttendanceCalendar } from "@/features/attendance";

export const metadata: Metadata = buildMetadata({
  title: "My Attendance",
  path: ROUTES.schoolAdmin.myAttendance,
  noIndex: true,
});

/**
 * The days a member of staff has checked in and out — their own, as a month.
 *
 * The same page the phone gives them: a square per day, and the day they pick
 * opening to every check-in and check-out it held.
 */
export default function MyAttendancePage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="My Attendance"
        description="Your month — the days you were in, and every check-in on them."
      />
      <MyAttendanceCalendar />
    </div>
  );
}
