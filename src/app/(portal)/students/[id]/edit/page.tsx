import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { canReadKid } from "@/server/auth/kid-access";
import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/rbac/access";
import { PageHeader } from "@/shared/ui/page-header";
import { StudentForm } from "@/features/students";
import { careFor } from "@/features/students/services/care-access";
import { familyFor } from "@/features/students/services/family-access";
import {
  getStudent,
  studentFormOptions,
} from "@/features/students/services/students.service";

export const metadata: Metadata = buildMetadata({
  title: "Edit Student",
  path: ROUTES.schoolAdmin.students,
  noIndex: true,
});

export default async function EditStudentPage({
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
  /* Editing the record is Write on Students for a written role. */
  if (user.role === ROLE.CUSTOM && !(await can(user, "students", "write"))) {
    redirect(ROUTES.schoolAdmin.studentDetail(kidId));
  }

  const [student, options] = await Promise.all([
    getStudent(kidId),
    studentFormOptions(),
  ]);
  if (!student) notFound();
  const shown = await familyFor(user, await careFor(user, student));

  return (
    <div className="space-y-4">
      <PageHeader
        title="Edit student"
        description={student.name ?? "Update the student profile."}
        backHref={ROUTES.schoolAdmin.studentDetail(kidId)}
      />
      <StudentForm
        mode="edit"
        studentId={student.id}
        initial={shown}
        options={options}
      />
    </div>
  );
}
