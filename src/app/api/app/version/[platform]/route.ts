import { db } from "@/server/db";
import { apiHandler, jsonError, jsonOk } from "@/server/http";

export const dynamic = "force-dynamic";

/**
 * GET /api/app/version/{platform} — what the phone should be running.
 *
 * The school keeps one row per platform in `app_versions` and edits it when a
 * build goes to the stores; the app asks on launch and puts up the update
 * screen when it is behind. No token: the check happens before anybody signs
 * in, and it says nothing about anybody.
 *
 * The shape is the old backend's, to the letter — the live app already speaks
 * it, so both apps can read the same row.
 */
export const GET = apiHandler(
  async (
    _request: Request,
    context: { params: Promise<{ platform: string }> },
  ) => {
    const { platform } = await context.params;
    const wanted = platform?.toLowerCase() === "ios" ? "ios" : "android";

    const row = await db.app_versions.findFirst({
      where: { platform: wanted, is_active: true, deleted_at: null },
      orderBy: { id: "desc" },
    });

    if (!row) return jsonError("App version not found", 404);

    return jsonOk(
      {
        latest_version: row.version,
        min_version: row.min_version,
        force_update: Boolean(row.force_update),
      },
      "OK",
    );
  },
);
