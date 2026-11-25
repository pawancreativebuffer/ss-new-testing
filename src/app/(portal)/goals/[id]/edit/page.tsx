import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import {
  getTaskAction,
  kidOptionsAction,
  skillOptionsAction,
  TaskForm,
} from "@/features/assessments";

export const metadata: Metadata = buildMetadata({
  title: "Edit Goal",
  noIndex: true,
});

export default async function EditGoalPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const taskId = Number(id);
  const [task, skills, kids] = await Promise.all([
    getTaskAction(taskId),
    skillOptionsAction(),
    kidOptionsAction(),
  ]);
  if (!task) notFound();

  return (
    <div className="space-y-4">
      <PageHeader
        title="Edit goal"
        description="Update goal details and students."
        backHref={ROUTES.schoolAdmin.goalDetail(taskId)}
      />
      <TaskForm
        mode="edit"
        taskId={taskId}
        initial={task}
        skillOptions={skills}
        kidOptions={kids}
      />
    </div>
  );
}
