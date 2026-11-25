import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { NoteDetailView } from "@/features/notes";
import { getNoteAction } from "@/features/notes/actions";

export const metadata: Metadata = buildMetadata({
  title: "Note",
  path: ROUTES.schoolAdmin.notes,
  noIndex: true,
});

export default async function NoteDetailPage({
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
        title={note.title ?? "Note"}
        description={note.student_name ? `For ${note.student_name}` : undefined}
        backHref={ROUTES.schoolAdmin.notes}
      />
      <NoteDetailView note={note} />
    </div>
  );
}
