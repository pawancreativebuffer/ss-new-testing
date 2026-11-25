import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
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

  return (
    <div className="space-y-4">
      <PageHeader
        title={calendar.title ?? "Calendar"}
        description={calendar.session ?? undefined}
        backHref={ROUTES.schoolAdmin.calendar}
        actions={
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
        }
      />
      <CalendarDetailView calendar={calendar} legend={legend} />
    </div>
  );
}
