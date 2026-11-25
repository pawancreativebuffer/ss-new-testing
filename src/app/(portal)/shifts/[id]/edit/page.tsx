import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { ShiftForm } from "@/features/shifts";
import { getShift } from "@/features/shifts/services/shifts.service";

export const metadata: Metadata = buildMetadata({
  title: "Edit Shift",
  path: ROUTES.schoolAdmin.shifts,
  noIndex: true,
});

export default async function EditShiftPage({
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
        title="Edit shift"
        description={shift.name ?? "Update the shift."}
        backHref={ROUTES.schoolAdmin.shiftDetail(shiftId)}
      />
      <ShiftForm mode="edit" shiftId={shift.id} initial={shift} />
    </div>
  );
}
