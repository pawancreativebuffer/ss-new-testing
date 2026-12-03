import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";

import { OFFICE_ROLES, ROLE, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { formatTimeLabel } from "@/lib/time";
import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/rbac/access";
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
  /* Editing is Write on Shifts for a written role, the office otherwise -
     the same line its save draws. Read only looks. */
  const user = await getCurrentUser();
  const canEdit =
    user?.role === ROLE.CUSTOM
      ? await can(user, "shifts", "write")
      : OFFICE_ROLES.includes(user?.role as Role);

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
          canEdit ? (
            <Button
              variant="soft-success"
              size="icon-sm"
              title="Edit"
              aria-label="Edit"
              render={<Link href={ROUTES.schoolAdmin.shiftEdit(shift.id)} />}
            >
              <Pencil className="size-4" />
            </Button>
          ) : undefined
        }
      />
      <ShiftDetailView shift={shift} />
    </div>
  );
}
