import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { htmlToPlainText } from "@/lib/format";
import { buildMetadata } from "@/lib/metadata";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/shared/ui/page-header";
import { getEventBySlug, getEventTotals } from "@/features/fundraising";

export const metadata: Metadata = buildMetadata({
  title: "Event Details",
  path: "/fundraising",
  noIndex: true,
});

/** One number worth reading at a glance. */
function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-control border border-border px-4 py-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-xl font-bold">{value}</div>
    </div>
  );
}

/** One fact: the name on the left, the answer on the right. */
function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex items-start justify-between gap-4 border-t border-border py-3 first:border-t-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-right text-[14px] font-semibold">{value || "—"}</dd>
    </div>
  );
}

export default async function EventDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const event = await getEventBySlug(slug);
  if (!event) notFound();

  const totals = await getEventTotals(event.id);
  const goal = event.goal_total_amount ?? 0;

  return (
    <div className="space-y-4">
      <PageHeader
        title={event.name ?? "Event"}
        description="Fundraising event overview."
        backHref={ROUTES.schoolAdmin.fundraising}
        actions={
          <Badge variant={event.status === 1 ? "success" : "neutral"}>
            {event.status === 1 ? "Live" : "Past"}
          </Badge>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2">
        <Metric
          label="Total Achieved"
          value={`$${Math.round(totals.totalAchieved)}`}
        />
        <Metric label="Goal" value={`$${Math.round(goal)}`} />
        {/* What was given rather than bought. The legacy event page led with
            this figure; here it was computed and then never shown, so the one
            number a fundraiser is asked for was the one missing. */}
        <Metric
          label="Total Donations"
          value={`$${Math.round(totals.totalDonations)}`}
        />
        <Metric label="Tickets Sold" value={String(totals.totalTickets)} />
        <Metric
          label="Sponsorships Sold"
          value={String(totals.totalSponsorships)}
        />
      </div>

      <dl className="rounded-control border border-border px-4">
        <Field
          label="Date"
          value={event.date ? event.date.slice(0, 10) : null}
        />
        <Field label="Time" value={event.time} />
        <Field label="Address" value={event.address} />
        <Field label="City" value={event.city} />
        <Field label="State" value={event.state} />
        <Field label="Country" value={event.country} />
        <Field
          label="Zip code"
          value={event.zip_code != null ? String(event.zip_code) : null}
        />
        <Field label="Main heading" value={event.main_heading} />
        <Field label="Sub heading" value={event.sub_heading} />
      </dl>

      <section className="space-y-1.5">
        <h3 className="text-sm font-bold">Donation text</h3>
        {/* Copy on file as HTML reached this panel with its tags in it; the
            markup becomes the line breaks this block keeps. */}
        <p className="text-sm whitespace-pre-wrap">
          {htmlToPlainText(event.donation_text) || "—"}
        </p>
      </section>
    </div>
  );
}
