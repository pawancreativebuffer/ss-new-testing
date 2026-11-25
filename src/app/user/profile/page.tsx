import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { PageHeader } from "@/shared/ui/page-header";
import { LogoutButton } from "@/features/auth";

export const metadata: Metadata = buildMetadata({
  title: "My Account",
  path: "/user/profile",
  noIndex: true,
});

/** Minimal frontend-user landing — confirms the user tier guard works. */
export default async function UserProfilePage() {
  const user = await getCurrentUser();
  return (
    <div className="mx-auto max-w-3xl p-6">
      <PageHeader
        title="My Account"
        description={`Welcome, ${user?.name ?? "—"}`}
        backHref={ROUTES.user.root}
        actions={<LogoutButton surface="user" />}
      />
      <p className="text-sm text-muted-foreground">
        Pledges, orders and invoices will appear here.
      </p>
    </div>
  );
}
