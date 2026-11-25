import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { kidById } from "@/server/repositories/posts.repository";
import { PageHeader } from "@/shared/ui/page-header";
import { StudentGallery } from "@/features/media";

export const metadata: Metadata = buildMetadata({
  title: "Media Gallery",
  path: ROUTES.schoolAdmin.media,
  noIndex: true,
});

export default async function MediaGalleryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const kidId = Number(id);
  if (!Number.isInteger(kidId)) notFound();

  const kid = await kidById(kidId);
  if (!kid) notFound();

  return (
    <div className="space-y-4">
      <PageHeader
        title={`${kid.name ?? "Student"}'s Media`}
        description="Posts shared for this student."
        backHref={ROUTES.schoolAdmin.media}
      />
      <StudentGallery kidId={kidId} />
    </div>
  );
}
