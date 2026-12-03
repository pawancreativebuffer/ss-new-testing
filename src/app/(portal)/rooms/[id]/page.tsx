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
import { RoomDetailView } from "@/features/rooms";
import { getRoom } from "@/features/rooms/services/rooms.service";

export const metadata: Metadata = buildMetadata({
  title: "Room",
  path: ROUTES.schoolAdmin.rooms,
  noIndex: true,
});

export default async function RoomDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const roomId = Number(id);
  if (!Number.isInteger(roomId)) notFound();

  const room = await getRoom(roomId);
  if (!room) notFound();
  /* Editing is Write on Rooms for a written role, the office otherwise -
     the same line its save draws. Read only looks. */
  const user = await getCurrentUser();
  const canEdit =
    user?.role === ROLE.CUSTOM
      ? await can(user, "rooms", "write")
      : OFFICE_ROLES.includes(user?.role as Role);

  return (
    <div className="space-y-4">
      <PageHeader
        title={room.name ?? "Room"}
        description={`${room.room_type_label}${
          room.capacity ? ` · Capacity ${room.capacity}` : ""
        }`}
        backHref={ROUTES.schoolAdmin.rooms}
        actions={
          canEdit ? (
            <Button
              variant="soft-success"
              size="icon-sm"
              title="Edit"
              aria-label="Edit"
              render={<Link href={ROUTES.schoolAdmin.roomEdit(room.id)} />}
            >
              <Pencil className="size-4" />
            </Button>
          ) : undefined
        }
      />
      <RoomDetailView room={room} />
    </div>
  );
}
