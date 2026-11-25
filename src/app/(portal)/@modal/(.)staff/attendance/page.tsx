import { FullPageLoad } from "@/shared/ui/full-page-load";

/**
 * `/staff/attendance`, opened from inside the app — a page, not a panel.
 *
 * Without this, `(.)staff/[id]` intercepted it with "attendance" as the id and
 * the panel showed a 404. The register is a full page, so it loads as one.
 */
export default function StaffAttendanceModal() {
  return <FullPageLoad />;
}
