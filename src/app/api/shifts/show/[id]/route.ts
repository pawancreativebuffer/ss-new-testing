import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { getShift } from "@/features/shifts/services/shifts.service";

export const dynamic = "force-dynamic";

/** GET /api/shifts/show/:id — shift detail with assigned teachers (mirrors legacy `show`). */
export const GET = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeSchoolApi(request, { module: "shifts" });
    if (auth.response) return auth.response;

    const { id } = await params;
    const shiftId = Number(id);
    if (!Number.isInteger(shiftId))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    const shift = await getShift(shiftId);
    if (!shift)
      return jsonError(
        "We could not find that shift. It may have been removed.",
        404,
      );
    return jsonOk(shift, "OK");
  },
);
