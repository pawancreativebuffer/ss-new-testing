import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { ConversationsView } from "@/features/conversations";

export const metadata: Metadata = buildMetadata({
  title: "Parent Messaging",
  path: ROUTES.schoolAdmin.conversations,
  noIndex: true,
});

export default function ConversationsPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Parent Messaging"
        description="Classroom- and administration-to-family group messaging, per student."
      />
      <ConversationsView />
    </div>
  );
}
