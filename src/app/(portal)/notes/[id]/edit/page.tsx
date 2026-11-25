import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { NoteForm } from "@/features/notes";
import { getNoteAction } from "@/features/notes/actions";

export const metadata: Metadata = buildMetadata({
  title: "Edit Note",
  path: ROUTES.schoolAdmin.notes,
  noIndex: true,
});

export default async function EditNotePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const noteId = Number(id);
  if (!Number.isInteger(noteId)) notFound();

  const note = await getNoteAction(noteId);
  if (!note) notFound();

  return (
    <div className="space-y-4">
      <PageHeader
        title="Edit note"
        description="Update this note."
        backHref={ROUTES.schoolAdmin.noteDetail(noteId)}
      />
      <NoteForm mode="edit" noteId={noteId} initial={note} />
    </div>
  );
}
