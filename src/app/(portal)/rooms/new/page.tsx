import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { RoomForm } from "@/features/rooms";

export const metadata: Metadata = buildMetadata({
  title: "Add Room",
  path: ROUTES.schoolAdmin.roomNew,
  noIndex: true,
});

export default function NewRoomPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Add room"
        description="Create a new classroom."
        backHref={ROUTES.schoolAdmin.rooms}
      />
      <RoomForm mode="create" />
    </div>
  );
}
