import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, MapPin } from "lucide-react";

import { ROUTES } from "@/config/routes";
import { htmlToPlainText } from "@/lib/format";
import { buildMetadata } from "@/lib/metadata";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getVacancy, JobApplyForm } from "@/features/vacancies";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const job = await getVacancy(Number(id));
  return buildMetadata({
    title: job?.title ? `${job.title} — Careers` : "Careers",
    path: `/job-detail/${id}`,
  });
}

/** Public job detail + application form (legacy `/job-detail/{id}` + `applyJob`). */
export default async function JobDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const job = await getVacancy(Number(id));
  if (!job || job.status !== 1) notFound();

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <Link
        href={ROUTES.public.jobList}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> All openings
      </Link>

      <div className="space-y-3">
        <h1 className="text-3xl font-semibold">{job.title}</h1>
        <div className="flex flex-wrap gap-2 text-sm">
          {job.location ? (
            <Badge variant="secondary">
              <MapPin className="size-3" /> {job.location}
            </Badge>
          ) : null}
          {job.contract ? (
            <Badge variant="secondary">{job.contract}</Badge>
          ) : null}
          {job.schedule_info ? (
            <Badge variant="secondary">{job.schedule_info}</Badge>
          ) : null}
          {job.pay_info ? (
            <Badge variant="secondary">{job.pay_info}</Badge>
          ) : null}
        </div>
      </div>

      {job.description ? (
        <div className="prose prose-sm max-w-none">
          {/* A posting on file as HTML used to reach applicants with its tags
              still in it. The markup becomes line breaks this block keeps. */}
          <p className="text-sm leading-relaxed whitespace-pre-wrap">
            {htmlToPlainText(job.description)}
          </p>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Apply for this position</CardTitle>
        </CardHeader>
        <CardContent>
          <JobApplyForm
            jobId={job.id}
            defaultPosition={job.title ?? undefined}
          />
        </CardContent>
      </Card>
    </div>
  );
}
