import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { RoomsTable } from "@/features/rooms";

export const metadata: Metadata = buildMetadata({
  title: "Rooms",
  path: ROUTES.schoolAdmin.rooms,
  noIndex: true,
});

export default function RoomsPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Rooms"
        description="Classrooms, capacity and age ranges."
      />
      <RoomsTable />
    </div>
  );
}
