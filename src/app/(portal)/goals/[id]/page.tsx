import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { getTaskAction, GoalDetailView } from "@/features/assessments";

export const metadata: Metadata = buildMetadata({
  title: "Goal Detail",
  noIndex: true,
});

export default async function GoalDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const task = await getTaskAction(Number(id));
  if (!task) notFound();

  return (
    <div className="space-y-4">
      <PageHeader
        title="Goal Detail"
        description="Students and assessment results."
        backHref={ROUTES.schoolAdmin.goals}
      />
      <GoalDetailView task={task} />
    </div>
  );
}
