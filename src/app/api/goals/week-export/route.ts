import type { NextRequest } from "next/server";

import { ROLE } from "@/config/constants";
import { getBearerUser, getCurrentUser } from "@/server/auth/session";
import { apiHandler, jsonError } from "@/server/http";
import { can } from "@/server/rbac/access";
import { buildWeekPacket } from "@/features/goals/services/goal-packet.service";
import { logReportAccess } from "@/features/goals/services/report-access.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/goals/week-export?kid_id=1&week=2026-08-24 — the week's packet.
 *
 * A Word document laid out like the school's own weekly sheet, for whichever
 * week is asked for; leaving `week` out gives the week running now. Scope is
 * checked the same way the sheet itself is, so a parent can only ever take
 * their own child's.
 */
export const GET = apiHandler(async (request: NextRequest) => {
  /* The web opens this as a plain link, carrying its session cookie and no
     token; the app sends a token. Either is a signed-in person. */
  const user =
    (await getCurrentUser()) ??
    (await getBearerUser(request, { writtenRole: true }));
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);
  /* A written role reads these with Read on the screen they come from. */
  if (user.role === ROLE.CUSTOM && !(await can(user, "goal_week", "read")))
    return jsonError(
      "Your role does not allow this. Ask the office if you need it.",
      403,
    );

  const params = request.nextUrl.searchParams;
  const kidId = Number(params.get("kid_id"));
  if (!Number.isInteger(kidId) || kidId <= 0) {
    return jsonError("Choose a student.", 422);
  }

  const week = params.get("week") ?? undefined;
  const { filename, buffer } = await buildWeekPacket(kidId, week, user);
  await logReportAccess(user, "downloaded", [kidId], "Week as Word", {
    ...(week ? { week } : {}),
  });

  return new Response(new Uint8Array(buffer), {
    headers: {
      "content-type":
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-disposition": `attachment; filename="${filename}"`,
    },
  });
});
