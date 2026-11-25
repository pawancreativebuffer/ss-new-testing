import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { OFFICE_ROLES, ROLE, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/rbac/access";
import { PageHeader } from "@/shared/ui/page-header";
import { CalendarForm } from "@/features/calendar";
import { getCalendar } from "@/features/calendar/services/calendar.service";

export const metadata: Metadata = buildMetadata({
  title: "Edit Calendar",
  path: ROUTES.schoolAdmin.calendar,
  noIndex: true,
});

export default async function EditCalendarPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect(ROUTES.auth.login);
  /* The office — or a written role with Write on the School calendar. */
  const writes =
    user.role === ROLE.CUSTOM
      ? await can(user, "calendar", "write")
      : OFFICE_ROLES.includes(user.role as Role);
  if (!writes) redirect(ROUTES.schoolAdmin.calendar);

  const { id } = await params;
  const calendarId = Number(id);
  if (!Number.isInteger(calendarId)) notFound();

  const calendar = await getCalendar(calendarId);
  if (!calendar) notFound();

  return (
    <div className="space-y-4">
      <PageHeader
        title="Update School Calendar"
        description="Edit this calendar."
        backHref={ROUTES.schoolAdmin.calendarDetail(calendarId)}
      />
      <CalendarForm mode="edit" initial={calendar} />
    </div>
  );
}
