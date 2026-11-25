import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { formatDate } from "@/lib/format";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { getCandidate } from "@/features/vacancies";

export const metadata: Metadata = buildMetadata({
  title: "Candidate Details",
  path: "/candidates",
  noIndex: true,
});

/** Strip any HTML tags from stored free-text (the legacy résumé "experience" is stored with markup). */
function stripTags(value: string | null): string {
  if (!value) return "";
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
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

export default async function CandidateDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const candidate = await getCandidate(Number(id));
  if (!candidate) notFound();

  return (
    <div className="space-y-4">
      <PageHeader
        title={candidate.name ?? "Candidate"}
        description={
          candidate.job_title
            ? `Applied for ${candidate.job_title}`
            : "Job application"
        }
        backHref={ROUTES.schoolAdmin.candidates}
      />

      <dl className="rounded-control border border-border px-4">
        <Field label="Email" value={candidate.email} />
        <Field label="Phone" value={candidate.phone} />
        <Field label="Position" value={candidate.position} />
        <Field
          label="Applied"
          value={candidate.created_at ? formatDate(candidate.created_at) : null}
        />
      </dl>

      <section className="space-y-1.5">
        <h3 className="text-sm font-bold">Experience</h3>
        <p className="text-sm whitespace-pre-wrap">
          {stripTags(candidate.tell_us_about_experience) || "—"}
        </p>
      </section>
    </div>
  );
}
