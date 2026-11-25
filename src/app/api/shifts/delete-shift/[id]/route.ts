import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { deleteShift } from "@/features/shifts/services/shifts.service";

/** POST /api/shifts/delete-shift/:id — soft-delete a shift (mirrors legacy `destroy`). */
export const POST = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAdminApi(request, {
      module: "shifts",
      needed: "write",
    });
    if (auth.response) return auth.response;

    const { id } = await params;
    const shiftId = Number(id);
    if (!Number.isInteger(shiftId))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    const result = await deleteShift(shiftId, auth.user.id);
    if (!result.ok) return jsonError(result.error, 400);
    return jsonOk({ id: shiftId }, "Shift deleted successfully.");
  },
);
