import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { NotesTable } from "@/features/notes";

export const metadata: Metadata = buildMetadata({
  title: "Notes",
  path: ROUTES.schoolAdmin.notes,
  noIndex: true,
});

export default function NotesPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Notes"
        description="Staff–parent notes about students, with approval and likes."
      />
      <NotesTable />
    </div>
  );
}
