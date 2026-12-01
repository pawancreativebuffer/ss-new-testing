import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { roomFormSchema } from "@/features/rooms/schemas";
import { createRoom } from "@/features/rooms/services/rooms.service";

/** POST /api/room/create — create a room (mirrors legacy `store`). */
export const POST = apiHandler(async (request: Request) => {
  /* Creating a room is Admin on Rooms for a written role; Write only edits. */
  const auth = await authorizeSchoolApi(request, {
    module: "rooms",
    needed: "admin",
  });
  if (auth.response) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = roomFormSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const id = await createRoom(parsed.data, auth.user.id);
  return jsonOk({ id }, "Room created successfully", 201);
});
