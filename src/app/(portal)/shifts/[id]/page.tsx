import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { formatTimeLabel } from "@/lib/time";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/shared/ui/page-header";
import { ShiftDetailView } from "@/features/shifts";
import { getShift } from "@/features/shifts/services/shifts.service";

export const metadata: Metadata = buildMetadata({
  title: "Shift",
  path: ROUTES.schoolAdmin.shifts,
  noIndex: true,
});

export default async function ShiftDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const shiftId = Number(id);
  if (!Number.isInteger(shiftId)) notFound();

  const shift = await getShift(shiftId);
  if (!shift) notFound();

  return (
    <div className="space-y-4">
      <PageHeader
        title={shift.name ?? "Shift"}
        description={
          shift.start_time && shift.end_time
            ? `${formatTimeLabel(shift.start_time)} - ${formatTimeLabel(shift.end_time)} · ${shift.shift_hours ?? "-"} hrs`
            : undefined
        }
        backHref={ROUTES.schoolAdmin.shifts}
        actions={
          <Button
            variant="soft-success"
            size="icon-sm"
            title="Edit"
            aria-label="Edit"
            render={<Link href={ROUTES.schoolAdmin.shiftEdit(shift.id)} />}
          >
            <Pencil className="size-4" />
          </Button>
        }
      />
      <ShiftDetailView shift={shift} />
    </div>
  );
}
