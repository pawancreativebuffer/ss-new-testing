import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";

import { OFFICE_ROLES, ROLE, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/rbac/access";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/shared/ui/page-header";
import { CalendarDetailView } from "@/features/calendar";
import {
  getCalendar,
  getDetailLegend,
} from "@/features/calendar/services/calendar.service";

export const metadata: Metadata = buildMetadata({
  title: "Calendar",
  path: ROUTES.schoolAdmin.calendar,
  noIndex: true,
});

export default async function CalendarDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const calendarId = Number(id);
  if (!Number.isInteger(calendarId)) notFound();

  const [calendar, legend] = await Promise.all([
    getCalendar(calendarId),
    getDetailLegend(),
  ]);
  if (!calendar) notFound();
  /* Editing a calendar is Write on School calendar for a written role, the
     office otherwise — the same line its save draws. Read only looks. */
  const user = await getCurrentUser();
  const canEdit =
    user?.role === ROLE.CUSTOM
      ? await can(user, "calendar", "write")
      : OFFICE_ROLES.includes(user?.role as Role);

  return (
    <div className="space-y-4">
      <PageHeader
        title={calendar.title ?? "Calendar"}
        description={calendar.session ?? undefined}
        backHref={ROUTES.schoolAdmin.calendar}
        actions={
          canEdit ? (
            <Button
              variant="soft-success"
              size="icon-sm"
              title="Edit"
              aria-label="Edit"
              render={
                <Link href={ROUTES.schoolAdmin.calendarEdit(calendar.id)} />
              }
            >
              <Pencil className="size-4" />
            </Button>
          ) : undefined
        }
      />
      <CalendarDetailView calendar={calendar} legend={legend} />
    </div>
  );
}
