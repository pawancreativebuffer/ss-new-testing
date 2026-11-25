import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/rbac/access";
import { PageHeader } from "@/shared/ui/page-header";
import { TeacherForm } from "@/features/teachers";
import { payFor } from "@/features/teachers/services/pay-access";
import {
  getTeacher,
  staffFormOptions,
} from "@/features/teachers/services/teachers.service";

export const metadata: Metadata = buildMetadata({
  title: "Edit Staff",
  path: ROUTES.schoolAdmin.staff,
  noIndex: true,
});

export default async function EditStaffPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const teacherId = Number(id);
  if (!Number.isInteger(teacherId)) notFound();
  /* Changing staff is Write on Staff list for a written role. */
  const user = await getCurrentUser();
  if (user?.role === ROLE.CUSTOM && !(await can(user, "staff", "write"))) {
    notFound();
  }

  const [teacher, options] = await Promise.all([
    getTeacher(teacherId),
    staffFormOptions(),
  ]);
  if (!teacher || !user) notFound();
  const shown = await payFor(user, teacher);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Edit staff"
        description={teacher.name ?? "Update the staff profile."}
        backHref={ROUTES.schoolAdmin.staffDetail(teacherId)}
      />
      <TeacherForm
        mode="edit"
        teacherId={teacher.id}
        initial={shown}
        options={options}
      />
    </div>
  );
}
