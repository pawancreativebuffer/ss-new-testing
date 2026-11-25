import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/rbac/access";
import { PageHeader } from "@/shared/ui/page-header";
import { QuestionForm } from "@/features/questionnaires";
import { getQuestion } from "@/features/questionnaires/services/questionnaires.service";

export const metadata: Metadata = buildMetadata({
  title: "Edit Question",
  path: ROUTES.schoolAdmin.questionnaire,
  noIndex: true,
});

export default async function EditQuestionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const questionId = Number(id);
  if (!Number.isInteger(questionId)) notFound();
  /* Changing questions is Admin on Questionnaire for a written role. */
  const user = await getCurrentUser();
  if (
    user?.role === ROLE.CUSTOM &&
    !(await can(user, "questionnaire", "admin"))
  ) {
    notFound();
  }

  const question = await getQuestion(questionId);
  if (!question) notFound();

  return (
    <div className="space-y-4">
      <PageHeader
        title="Edit question"
        description="Update this question."
        backHref={ROUTES.schoolAdmin.questionnaire}
      />
      <QuestionForm mode="edit" initial={question} />
    </div>
  );
}
