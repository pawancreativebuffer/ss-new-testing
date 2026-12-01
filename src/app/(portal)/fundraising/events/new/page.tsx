import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/rbac/access";
import { PageHeader } from "@/shared/ui/page-header";
import { EventForm } from "@/features/fundraising";

export const metadata: Metadata = buildMetadata({
  title: "Create Event",
  path: ROUTES.schoolAdmin.fundraisingEventNew,
  noIndex: true,
});

export default async function CreateEventPage() {
  /* Creating is Admin for a written role; Write only edits. */
  const user = await getCurrentUser();
  if (
    user?.role === ROLE.CUSTOM &&
    !(await can(user, "fundraising", "admin"))
  ) {
    redirect(ROUTES.schoolAdmin.fundraising);
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Create Event"
        description="Set up a new fundraising event."
        backHref={ROUTES.schoolAdmin.fundraising}
      />
      <EventForm mode="create" />
    </div>
  );
}
