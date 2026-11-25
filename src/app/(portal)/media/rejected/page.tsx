import type { Metadata } from "next";

import type { Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { MediaWall } from "@/features/media";
import { wallRoleFor } from "@/features/media/services/media.service";

export const metadata: Metadata = buildMetadata({
  title: "Rejected",
  path: ROUTES.schoolAdmin.mediaRejected,
  noIndex: true,
});

/** The wall's "Rejected" pile — the office's, and its own address. */
export default async function RejectedMediaPage() {
  const user = await getCurrentUser();
  /* A written role is drawn the wall of the office or of a teacher. */
  const role = (await wallRoleFor(user)) as Role;

  return (
    <div className="space-y-4">
      <MediaWall role={role} tab="rejected" />
    </div>
  );
}
