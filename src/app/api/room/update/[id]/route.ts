import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { roomFormSchema } from "@/features/rooms/schemas";
import { updateRoom } from "@/features/rooms/services/rooms.service";

/** POST /api/room/update/:id — update a room (mirrors legacy `update`). */
export const POST = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeSchoolApi(request, {
      module: "rooms",
      needed: "write",
    });
    if (auth.response) return auth.response;

    const { id } = await params;
    const roomId = Number(id);
    if (!Number.isInteger(roomId))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    const body = await request.json().catch(() => null);
    const parsed = roomFormSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(
        "Please check the details and try again.",
        422,
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      );
    }

    const ok = await updateRoom(roomId, parsed.data, auth.user.id);
    if (!ok)
      return jsonError(
        "We could not find that room. It may have been removed.",
        404,
      );
    return jsonOk({ id: roomId }, "Room updated successfully");
  },
);
