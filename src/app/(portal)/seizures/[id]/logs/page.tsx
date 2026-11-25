import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { canReadKid } from "@/server/auth/kid-access";
import { getCurrentUser } from "@/server/auth/session";
import { PageHeader } from "@/shared/ui/page-header";
import { SeizureLogsTable } from "@/features/medical";
import {
  kidName,
  seizuresByStudent,
} from "@/features/medical/services/seizures.service";

export const metadata: Metadata = buildMetadata({
  title: "Seizure Logs",
  path: ROUTES.schoolAdmin.seizures,
  noIndex: true,
});

/** Per-student seizure logs. The `[id]` segment here is the KID id (legacy `studentLogs`). */
export default async function SeizureLogsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const kidId = Number(id);
  if (!Number.isInteger(kidId)) notFound();
  /* A child's seizures are health records: open to whoever may read that
     child's on Seizures, as the list and the download already ask. */
  const user = await getCurrentUser();
  if (!user || !(await canReadKid(user, kidId, "seizures"))) notFound();

  const [name, seizures] = await Promise.all([
    kidName(kidId),
    seizuresByStudent(kidId),
  ]);
  if (name === null && seizures.length === 0) notFound();

  return (
    <div className="space-y-4">
      <PageHeader
        title={name ?? "Student"}
        description="Seizure log"
        backHref={ROUTES.schoolAdmin.seizures}
      />
      <SeizureLogsTable kidId={kidId} kidName={name} seizures={seizures} />
    </div>
  );
}
