import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import {
  kidOptionsAction,
  skillOptionsAction,
  TaskForm,
} from "@/features/assessments";

export const metadata: Metadata = buildMetadata({
  title: "Add Goal",
  path: ROUTES.schoolAdmin.goalNew,
  noIndex: true,
});

export default async function NewGoalPage() {
  const [skills, kids] = await Promise.all([
    skillOptionsAction(),
    kidOptionsAction(),
  ]);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Add goal"
        description="Create an assessment goal."
        backHref={ROUTES.schoolAdmin.goals}
      />
      <TaskForm mode="create" skillOptions={skills} kidOptions={kids} />
    </div>
  );
}
