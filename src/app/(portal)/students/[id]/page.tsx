import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { canReadKid } from "@/server/auth/kid-access";
import { getCurrentUser } from "@/server/auth/session";
import { PageHeader } from "@/shared/ui/page-header";
import { StudentDetailView } from "@/features/students";
import { careFor } from "@/features/students/services/care-access";
import { familyFor } from "@/features/students/services/family-access";
import { getStudent } from "@/features/students/services/students.service";

export const metadata: Metadata = buildMetadata({
  title: "Student",
  path: ROUTES.schoolAdmin.students,
  noIndex: true,
});

export default async function StudentDetailPage({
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
  if (!user || !(await canReadKid(user, kidId))) notFound();

  const found = await getStudent(kidId);
  if (!found) notFound();
  const student = await familyFor(user, await careFor(user, found));

  return (
    <div className="space-y-4">
      <PageHeader
        title={student.name ?? "Student"}
        description={
          student.admission_number
            ? `Admission #${student.admission_number}`
            : "Student profile"
        }
        backHref={ROUTES.schoolAdmin.students}
      />
      <StudentDetailView student={student} />
    </div>
  );
}
