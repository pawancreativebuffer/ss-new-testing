import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { roomMembersSchema } from "@/features/rooms/schemas";
import {
  roomMemberOptions,
  setRoomMembers,
} from "@/features/rooms/services/rooms.service";

/**
 * GET /api/room/assign — everyone a room can be filled with.
 *
 * The whole school, both lists: a room is filled from the people the school
 * has, and a child already in another room is exactly who somebody is moving.
 */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "rooms" });
  if (auth.response) return auth.response;
  return jsonOk(await roomMemberOptions(), "OK");
});

/**
 * POST /api/room/assign — set who is in a room.
 *
 * Each list, when sent, is the whole list: what arrives is who is in the room
 * afterwards. A child moves out of whichever room of the same kind they were
 * in; staff keep the other rooms they teach in.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "rooms",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const parsed = roomMembersSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success)
    return jsonError("Choose who belongs in this room.", 422);

  const result = await setRoomMembers(parsed.data, auth.user);
  if (!result.ok)
    return jsonError(
      result.error ?? "We could not find that room. It may have been removed.",
      result.status ?? 404,
    );
  return jsonOk({ id: parsed.data.room_id }, "Room updated successfully");
});
