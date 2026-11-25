import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { htmlToPlainText } from "@/lib/format";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { CandidatesTable, getVacancy } from "@/features/vacancies";

export const metadata: Metadata = buildMetadata({
  title: "Job Details",
  path: "/jobs",
  noIndex: true,
});

/** One fact: the name on the left, the answer on the right. */
function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex items-start justify-between gap-4 border-t border-border py-3 first:border-t-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-right text-[14px] font-semibold">{value || "—"}</dd>
    </div>
  );
}

export default async function JobDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const job = await getVacancy(Number(id));
  if (!job) notFound();

  return (
    <div className="space-y-4">
      <PageHeader
        title={job.title ?? "Job"}
        description="Job details and applicants."
        backHref={ROUTES.schoolAdmin.jobs}
      />

      <dl className="rounded-control border border-border px-4">
        <Field label="Job Title" value={job.title} />
        <Field label="Location" value={job.location} />
        <Field label="Contract" value={job.contract} />
        <Field label="Schedule" value={job.schedule_info} />
        <Field label="Pay" value={job.pay_info} />
        <Field label="Expected hours" value={job.expected_hours_info} />
      </dl>

      <section className="space-y-1.5">
        <h3 className="text-sm font-bold">Description</h3>
        {/* Stored markup becomes its own line breaks, which this block keeps —
            the old reading flattened a posting into one run-on paragraph. */}
        <p className="text-sm whitespace-pre-wrap">
          {htmlToPlainText(job.description) || "—"}
        </p>
      </section>

      <div className="space-y-3">
        <h3 className="text-sm font-bold">Applicants</h3>
        <CandidatesTable jobId={job.id} layout="cards" />
      </div>
    </div>
  );
}
