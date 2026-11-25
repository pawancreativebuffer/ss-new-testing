import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { StudentsTable } from "@/features/students";

export const metadata: Metadata = buildMetadata({
  title: "Students",
  path: ROUTES.schoolAdmin.students,
  noIndex: true,
});

export default async function StudentsPage({
  searchParams,
}: {
  searchParams: Promise<{ attendance_status?: string }>;
}) {
  const { attendance_status } = await searchParams;
  const initialAttendance =
    attendance_status === "present" || attendance_status === "absent"
      ? attendance_status
      : undefined;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Students"
        description="Manage student profiles, guardians and onboarding."
      />
      <StudentsTable initialAttendanceStatus={initialAttendance} />
    </div>
  );
}
