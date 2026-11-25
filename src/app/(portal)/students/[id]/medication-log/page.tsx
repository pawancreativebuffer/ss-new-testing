import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { canReadKid } from "@/server/auth/kid-access";
import { getCurrentUser } from "@/server/auth/session";
import { PageHeader } from "@/shared/ui/page-header";
import { getMedicationLogs } from "@/features/medical/services/medical.service";
import { MedicationLogTable } from "@/features/students";
import { getStudent } from "@/features/students/services/students.service";

export const metadata: Metadata = buildMetadata({
  title: "Medication Logs",
  path: ROUTES.schoolAdmin.students,
  noIndex: true,
});

export default async function MedicationLogPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const kidId = Number(id);
  if (!Number.isInteger(kidId)) notFound();
  /*
   * A teacher reaches their own rooms, and no further.
   *
   * The lists are already scoped, but a page is reached by typing its address
   * as well — so the record itself is what says who may read it, exactly as the
   * mobile API does before answering for the same child.
   */
  const user = await getCurrentUser();
  /* The log is Medications & physicians, not the record it hangs off. */
  if (!user || !(await canReadKid(user, kidId, "student_health"))) notFound();

  const student = await getStudent(kidId);
  if (!student) notFound();

  const logs = await getMedicationLogs(kidId);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Students Medication Logs"
        description={student.name ?? undefined}
        backHref={ROUTES.schoolAdmin.studentDetail(kidId)}
      />
      <MedicationLogTable kidId={kidId} logs={logs} />
    </div>
  );
}
