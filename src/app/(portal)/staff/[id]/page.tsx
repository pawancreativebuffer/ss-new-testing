import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { PageHeader } from "@/shared/ui/page-header";
import { TeacherDetailView } from "@/features/teachers";
import { payFor } from "@/features/teachers/services/pay-access";
import { getTeacher } from "@/features/teachers/services/teachers.service";

export const metadata: Metadata = buildMetadata({
  title: "Staff member",
  path: ROUTES.schoolAdmin.staff,
  noIndex: true,
});

export default async function StaffDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const teacherId = Number(id);
  if (!Number.isInteger(teacherId)) notFound();

  const user = await getCurrentUser();
  const found = await getTeacher(teacherId);
  if (!found || !user) notFound();
  const teacher = await payFor(user, found);

  return (
    <div className="space-y-4">
      <PageHeader
        title={teacher.name ?? "Staff member"}
        description={teacher.designation ?? "Staff profile"}
        backHref={ROUTES.schoolAdmin.staff}
      />
      <TeacherDetailView teacher={teacher} />
    </div>
  );
}
