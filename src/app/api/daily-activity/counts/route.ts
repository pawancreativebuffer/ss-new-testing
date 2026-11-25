import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { dailyActivityQuerySchema } from "@/features/daily-activity/schemas";
import {
  approvedMediaCount,
  approvedNotesCount,
  pendingMediaCount,
  pendingNotesCount,
} from "@/features/daily-activity/services/daily-activity.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/daily-activity/counts — the two numbers on the tab labels.
 *
 * Both in one call. They are shown side by side and are always wanted together,
 * so two round trips would be one more than the screen needs.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "daily_activity" });
  if (auth.response) return auth.response;

  const parsed = dailyActivityQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  /* All four in one call — the tabs are always drawn together, and four
     round trips for four numbers is three too many. The approved pair is new;
     an older app reads the two it knows and ignores the rest. */
  const [media, notes, approvedMedia, approvedNotes] = await Promise.all([
    pendingMediaCount(parsed.data, auth.user),
    pendingNotesCount(parsed.data, auth.user),
    approvedMediaCount(parsed.data, auth.user),
    approvedNotesCount(parsed.data, auth.user),
  ]);
  return jsonOk(
    {
      pending_media: media,
      pending_notes: notes,
      approved_media: approvedMedia,
      approved_notes: approvedNotes,
    },
    "OK",
  );
});
