import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { OFFICE_ROLES, ROLE, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { PageHeader } from "@/shared/ui/page-header";
import { CustomEventsTable } from "@/features/calendar";

export const metadata: Metadata = buildMetadata({
  title: "Custom Events",
  path: ROUTES.schoolAdmin.customEvents,
  noIndex: true,
});

// Custom-event legend management is the office's (legacy `custom.event.index`, School Admin only; Admin now too).
export default async function CustomEventsPage() {
  const user = await getCurrentUser();
  if (!user) redirect(ROUTES.auth.login);
  /* The office — or a written role that reaches Custom events (the proxy has
     already asked; the list's buttons follow its level). */
  if (user.role !== ROLE.CUSTOM && !OFFICE_ROLES.includes(user.role as Role))
    redirect(ROUTES.schoolAdmin.calendar);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Custom Events"
        description="The legend of reusable event types used on the school calendar."
        backHref={ROUTES.schoolAdmin.calendar}
      />
      <CustomEventsTable />
    </div>
  );
}
