import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { NoteForm } from "@/features/notes";

export const metadata: Metadata = buildMetadata({
  title: "Add Note",
  path: ROUTES.schoolAdmin.noteNew,
  noIndex: true,
});

export default function NewNotePage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Add note"
        description="Create a note about a student."
        backHref={ROUTES.schoolAdmin.notes}
      />
      <NoteForm mode="create" />
    </div>
  );
}
