import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { RoomHistoryTable } from "@/features/rooms";
import { roomFilterOptions } from "@/features/rooms/services/rooms.service";

export const metadata: Metadata = buildMetadata({
  title: "Rooms History",
  path: ROUTES.schoolAdmin.roomHistory,
  noIndex: true,
});

export default async function RoomsHistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ room?: string }>;
}) {
  const { room } = await searchParams;
  const roomId =
    room && Number.isInteger(Number(room)) ? Number(room) : undefined;
  const rooms = await roomFilterOptions();

  /*
   * The heading says which log is open.
   *
   * Asked for one room, the list no longer offers the room picker, so the
   * title is the only thing left to say whose history is on the screen — and
   * "across all rooms" over one room's log is the confusion itself.
   */
  const openedRoom = roomId
    ? rooms.find((option) => Number(option.value) === roomId)
    : undefined;

  return (
    <div className="space-y-4">
      <PageHeader
        title={
          roomId ? `${openedRoom?.label ?? "Room"} · History` : "Rooms History"
        }
        description={
          roomId
            ? "Student room-assignment history for this room."
            : "Student room-assignment history across all rooms."
        }
        backHref={ROUTES.schoolAdmin.rooms}
      />
      <RoomHistoryTable rooms={rooms} initialRoom={roomId} />
    </div>
  );
}
