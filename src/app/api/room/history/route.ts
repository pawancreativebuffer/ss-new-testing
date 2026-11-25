import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { roomHistoryQuerySchema } from "@/features/rooms/schemas";
import { getAssignmentHistory } from "@/features/rooms/services/rooms.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/room/history — who was moved in or out of a room, and by whom
 * (legacy `RoomController@history`, and the portal's Rooms → History page).
 *
 * The portal reached this through a server action, which a phone cannot call.
 * Filters travel in the body: `room` narrows to one room, `search` matches the
 * child's name.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "rooms" });
  if (auth.response) return auth.response;

  const parsed = roomHistoryQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  return jsonOk(await getAssignmentHistory(parsed.data), "OK");
});
