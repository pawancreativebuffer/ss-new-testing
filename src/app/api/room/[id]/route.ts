import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { getRoom } from "@/features/rooms/services/rooms.service";

export const dynamic = "force-dynamic";

/** GET /api/room/:id — room detail with students + staff (mirrors legacy `detail`). */
export const GET = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeSchoolApi(request, { module: "rooms" });
    if (auth.response) return auth.response;

    const { id } = await params;
    const roomId = Number(id);
    if (!Number.isInteger(roomId))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    const room = await getRoom(roomId);
    if (!room)
      return jsonError(
        "We could not find that room. It may have been removed.",
        404,
      );
    return jsonOk(room, "OK");
  },
);
