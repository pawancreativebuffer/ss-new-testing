import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/rbac/access";
import { PageHeader } from "@/shared/ui/page-header";
import { RoomForm } from "@/features/rooms";

export const metadata: Metadata = buildMetadata({
  title: "Add Room",
  path: ROUTES.schoolAdmin.roomNew,
  noIndex: true,
});

export default async function NewRoomPage() {
  /* Creating a room is Admin on Rooms for a written role; Write only edits and
     assigns. */
  const user = await getCurrentUser();
  if (user?.role === ROLE.CUSTOM && !(await can(user, "rooms", "admin"))) {
    redirect(ROUTES.schoolAdmin.rooms);
  }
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
