import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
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

  return (
    <div className="space-y-4">
      <PageHeader
        title={room.name ?? "Room"}
        description={`${room.room_type_label}${
          room.capacity ? ` · Capacity ${room.capacity}` : ""
        }`}
        backHref={ROUTES.schoolAdmin.rooms}
        actions={
          <Button
            variant="soft-success"
            size="icon-sm"
            title="Edit"
            aria-label="Edit"
            render={<Link href={ROUTES.schoolAdmin.roomEdit(room.id)} />}
          >
            <Pencil className="size-4" />
          </Button>
        }
      />
      <RoomDetailView room={room} />
    </div>
  );
}
