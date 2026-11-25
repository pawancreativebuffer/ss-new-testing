import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/rbac/access";
import { PageHeader } from "@/shared/ui/page-header";
import { QuestionForm } from "@/features/questionnaires";

export const metadata: Metadata = buildMetadata({
  title: "Add Question",
  path: ROUTES.schoolAdmin.questionnaireNew,
  noIndex: true,
});

export default async function NewQuestionPage() {
  /* Writing questions is Admin on Questionnaire for a written role. */
  const user = await getCurrentUser();
  if (
    user?.role === ROLE.CUSTOM &&
    !(await can(user, "questionnaire", "admin"))
  ) {
    redirect(ROUTES.schoolAdmin.questionnaire);
  }
  return (
    <div className="space-y-4">
      <PageHeader
        title="Add question"
        description="Create a questionnaire question."
        backHref={ROUTES.schoolAdmin.questionnaire}
      />
      <QuestionForm mode="create" />
    </div>
  );
}
