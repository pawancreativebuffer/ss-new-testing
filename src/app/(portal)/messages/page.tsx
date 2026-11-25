import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { ChatFlowView } from "@/features/messaging";

export const metadata: Metadata = buildMetadata({
  title: "Messages",
  path: ROUTES.schoolAdmin.messages,
  noIndex: true,
});

export default function MessagesPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Messages"
        description="Every conversation in one place — students, staff and admins."
      />
      <ChatFlowView />
    </div>
  );
}
