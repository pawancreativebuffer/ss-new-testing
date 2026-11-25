import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { RoomForm } from "@/features/rooms";
import { getRoom } from "@/features/rooms/services/rooms.service";

export const metadata: Metadata = buildMetadata({
  title: "Edit Room",
  path: ROUTES.schoolAdmin.rooms,
  noIndex: true,
});

export default async function EditRoomPage({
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
        title="Edit room"
        description={room.name ?? "Update the room."}
        backHref={ROUTES.schoolAdmin.roomDetail(roomId)}
      />
      <RoomForm mode="edit" roomId={room.id} initial={room} />
    </div>
  );
}
