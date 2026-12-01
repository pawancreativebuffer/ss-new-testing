import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { deactivateRoom } from "@/features/rooms/services/rooms.service";

/** DELETE /api/room/delete/:id — deactivate (soft-delete) a room (mirrors legacy `delete`). */
export const DELETE = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeSchoolApi(request, {
      module: "rooms",
      needed: "admin",
    });
    if (auth.response) return auth.response;

    const { id } = await params;
    const roomId = Number(id);
    if (!Number.isInteger(roomId))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    const ok = await deactivateRoom(roomId, auth.user.id);
    if (!ok)
      return jsonError(
        "We could not find that room. It may have been removed.",
        404,
      );
    return jsonOk({ id: roomId }, "Room deactivated successfully");
  },
);
