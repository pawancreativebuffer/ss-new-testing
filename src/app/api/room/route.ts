import { ROLE } from "@/config/constants";
import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { roomIdsForTeacherUser } from "@/server/repositories/rooms.repository";
import { roomListQuerySchema } from "@/features/rooms/schemas";
import { listRooms } from "@/features/rooms/services/rooms.service";

export const dynamic = "force-dynamic";

/** POST /api/room — paginated rooms list (mirrors legacy `list`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "rooms" });
  if (auth.response) return auth.response;

  const parsed = roomListQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  /*
   * A teacher's rooms are their own.
   *
   * The list is a record of the school, and the office keeps it; a teacher
   * opens it to find the room they teach in, not the other twelve. The office
   * still sees everything.
   */
  const scope =
    auth.user.role === ROLE.TEACHER
      ? await roomIdsForTeacherUser(auth.user.id)
      : undefined;

  const result = await listRooms(parsed.data, scope);
  return jsonOk(result, "OK");
});
