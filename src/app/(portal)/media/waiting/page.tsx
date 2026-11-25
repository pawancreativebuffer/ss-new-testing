import type { Metadata } from "next";

import type { Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { MediaWall } from "@/features/media";
import { wallRoleFor } from "@/features/media/services/media.service";

export const metadata: Metadata = buildMetadata({
  title: "Waiting",
  path: ROUTES.schoolAdmin.mediaWaiting,
  noIndex: true,
});

/** The wall's "Waiting" pile — the office's, and its own address. */
export default async function WaitingMediaPage() {
  const user = await getCurrentUser();
  /* A written role is drawn the wall of the office or of a teacher. */
  const role = (await wallRoleFor(user)) as Role;

  return (
    <div className="space-y-4">
      <MediaWall role={role} tab="pending" />
    </div>
  );
}
