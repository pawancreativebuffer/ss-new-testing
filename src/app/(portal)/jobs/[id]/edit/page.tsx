import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { getVacancy, VacancyForm } from "@/features/vacancies";

export const metadata: Metadata = buildMetadata({
  title: "Edit Job",
  path: "/jobs",
  noIndex: true,
});

export default async function EditJobPage({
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
        title="Edit Job"
        description={job.title ?? undefined}
        backHref={ROUTES.schoolAdmin.jobDetail(job.id)}
      />
      <VacancyForm mode="edit" jobId={job.id} initial={job} />
    </div>
  );
}
