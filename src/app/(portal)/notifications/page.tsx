import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { NotificationsCenter } from "@/features/notifications";

export const metadata: Metadata = buildMetadata({
  title: "Notifications",
  path: ROUTES.schoolAdmin.notifications,
  noIndex: true,
});

export default function NotificationsPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Notifications"
        description="Your in-app notifications."
      />
      <NotificationsCenter />
    </div>
  );
}
