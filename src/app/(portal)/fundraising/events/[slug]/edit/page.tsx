import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { EventForm, getEventBySlug } from "@/features/fundraising";

export const metadata: Metadata = buildMetadata({
  title: "Edit Event",
  path: "/fundraising",
  noIndex: true,
});

export default async function EditEventPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const event = await getEventBySlug(slug);
  if (!event) notFound();

  return (
    <div className="space-y-4">
      <PageHeader
        title="Edit Event"
        description={event.name ?? undefined}
        backHref={ROUTES.schoolAdmin.fundraisingEventDetail(slug)}
      />
      <EventForm mode="edit" eventId={event.id} initial={event} />
    </div>
  );
}
