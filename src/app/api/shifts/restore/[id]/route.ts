import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { restoreShift } from "@/features/shifts/services/shifts.service";

/** POST /api/shifts/restore/:id — restore + re-activate a shift (mirrors legacy `restore`). */
export const POST = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAdminApi(request, {
      module: "shifts",
      needed: "admin",
    });
    if (auth.response) return auth.response;

    const { id } = await params;
    const shiftId = Number(id);
    if (!Number.isInteger(shiftId))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    const ok = await restoreShift(shiftId, auth.user.id);
    if (!ok)
      return jsonError(
        "We could not find that shift. It may have been removed.",
        404,
      );
    return jsonOk(
      { id: shiftId },
      "Shift restored and status updated to active.",
    );
  },
);
