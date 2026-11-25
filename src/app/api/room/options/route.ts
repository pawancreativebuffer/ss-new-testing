import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk } from "@/server/http";
import { roomFilterOptions } from "@/features/rooms/services/rooms.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/room/options — every room as `{ value, label }`, for the history
 * filter (legacy `RoomController@history`, which passes the same list to its
 * "All Rooms" dropdown).
 *
 * Deliberately includes deactivated rooms: history is about where children
 * *were*, and a room being retired is exactly when its past matters.
 *
 * A static segment, so it is matched before `/api/room/[id]`.
 */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "rooms" });
  if (auth.response) return auth.response;

  return jsonOk(await roomFilterOptions(), "OK");
});
