import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { PageHeader } from "@/shared/ui/page-header";
import { DocumentsView } from "@/features/documents";

export const metadata: Metadata = buildMetadata({
  title: "Documents",
  path: ROUTES.schoolAdmin.documents,
  noIndex: true,
});

export default function DocumentsPage() {
  return (
    <div className="space-y-4">
      <PageHeader
        title="Documents"
        description="Forms, requests, and documents shared with staff and families — with signatures."
      />
      <DocumentsView />
    </div>
  );
}
