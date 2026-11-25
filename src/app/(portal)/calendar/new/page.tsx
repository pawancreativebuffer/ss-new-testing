import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { OFFICE_ROLES, ROLE, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/rbac/access";
import { PageHeader } from "@/shared/ui/page-header";
import { CalendarForm } from "@/features/calendar";

export const metadata: Metadata = buildMetadata({
  title: "Add Calendar",
  path: ROUTES.schoolAdmin.calendarNew,
  noIndex: true,
});

// Only School Admins can create calendars (legacy `CalendarController`).
export default async function NewCalendarPage() {
  const user = await getCurrentUser();
  if (!user) redirect(ROUTES.auth.login);
  /* The office — or a written role with Write on the School calendar. */
  const writes =
    user.role === ROLE.CUSTOM
      ? await can(user, "calendar", "write")
      : OFFICE_ROLES.includes(user.role as Role);
  if (!writes) redirect(ROUTES.schoolAdmin.calendar);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Add school calendar"
        description="Create an academic-year calendar."
        backHref={ROUTES.schoolAdmin.calendar}
      />
      <CalendarForm mode="create" />
    </div>
  );
}
