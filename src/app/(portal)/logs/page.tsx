import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { LogsView } from "@/features/logs";

export const metadata: Metadata = buildMetadata({
  title: "Logs",
  path: ROUTES.schoolAdmin.logs,
  noIndex: true,
});

/**
 * Logs viewers (legacy `schoolManagement\LogController`). Admin / school-admin only — error
 * logs carry stack traces and request payloads.
 */
export default async function LogsPage() {
  const user = await getCurrentUser();
  if (!user) redirect(ROUTES.auth.login);
  /* The office — or a written role, which the proxy has already let in on its
     level for Logs. */
  if (user.role !== ROLE.SCHOOL_ADMIN && user.role !== ROLE.CUSTOM) {
    redirect(ROUTES.schoolAdmin.dashboard);
  }

  return <LogsView />;
}
