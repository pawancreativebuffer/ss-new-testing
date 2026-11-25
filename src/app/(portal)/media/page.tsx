import type { Metadata } from "next";

import type { Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { MediaWall } from "@/features/media";
import { wallRoleFor } from "@/features/media/services/media.service";

export const metadata: Metadata = buildMetadata({
  title: "Media",
  path: ROUTES.schoolAdmin.media,
  noIndex: true,
});

/**
 * The media wall — the same screen the phone app shows.
 *
 * The old page listed every student with a media count and made you open a
 * gallery per child; a school looking at its own photographs wants to see them,
 * not a table about them. The per-student gallery is still there behind
 * `/media/{kidId}` for anyone linking straight to it.
 */
export default async function MediaPage() {
  const user = await getCurrentUser();
  /* A written role is drawn the wall of the office or of a teacher. */
  const role = (await wallRoleFor(user)) as Role;

  return (
    <div className="space-y-4">
      {/* The wall draws the page's heading itself — its tabs sit in that band. */}
      <MediaWall role={role} />
    </div>
  );
}
