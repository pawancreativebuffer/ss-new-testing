import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { PageHeader } from "@/shared/ui/page-header";
import { getProfile, MyProfileView } from "@/features/settings";

export const metadata: Metadata = buildMetadata({
  title: "Profile",
  path: ROUTES.schoolAdmin.myProfile,
  noIndex: true,
});

/** A member of staff's own record, read-only — the app's "My Profile". */
export default async function MyProfilePage() {
  const user = await getCurrentUser();
  if (!user) notFound();

  const profile = await getProfile(user);
  if (!profile) notFound();

  return (
    <div className="space-y-4">
      <PageHeader
        title="Profile"
        description="Your record as the school holds it. Settings is where you change it."
      />
      <MyProfileView profile={profile} />
    </div>
  );
}
