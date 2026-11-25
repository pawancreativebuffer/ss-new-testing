import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { PageHeader } from "@/shared/ui/page-header";
import { getProfile, SettingsView } from "@/features/settings";

export const metadata: Metadata = buildMetadata({
  title: "Settings",
  path: ROUTES.schoolAdmin.settings,
  noIndex: true,
});

/**
 * Settings / Profile (legacy `schoolManagement\SettingsController`). Server component:
 * loads the logged-in user's profile (+ linked teacher row) and renders the tabbed editor.
 */
export default async function SettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect(ROUTES.auth.login);

  const profile = await getProfile(user);
  if (!profile) redirect(ROUTES.auth.login);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Settings"
        description="Your profile, as the school holds it."
      />
      <SettingsView profile={profile} />
    </div>
  );
}
