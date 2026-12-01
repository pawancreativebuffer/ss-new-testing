"use server";

/**
 * Server actions for the Rooms feature (web UI). Authenticates via the session cookie and
 * enforces the office roles, then delegates to the rooms service. Create/update take
 * a plain object (no file upload).
 */
import { revalidatePath } from "next/cache";

import { ROUTES } from "@/config/routes";
import { officeUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

import {
  roomFormSchema,
  roomHistoryQuerySchema,
  roomListQuerySchema,
  roomMembersSchema,
  type RoomFormInput,
} from "./schemas";
import {
  activateRoom,
  createRoom,
  deactivateRoom,
  getAssignmentHistory,
  listRooms,
  roomMemberOptions,
  setRoomMembers,
  updateRoom,
} from "./services/rooms.service";
import type { RoomHistoryRow, RoomListItem } from "./types";

type ActionResult =
  | { ok: true; id?: number }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/**
 * The room register is the office's.
 *
 * Every action here was behind the school-portal role, a teacher included, and
 * `setRoomMembers` is the worst door in the portal: each list it is sent is the
 * whole list, so one call both empties a room and fills another — and because
 * `canReadKid` derives a teacher's reach from the children in their rooms, a
 * teacher who put the whole school on their own roster was from then on
 * entitled to every child's attendance, daily activity, goals, incidents,
 * medication and media.
 *
 * Nobody loses a screen by this: `/rooms/**` is already office-only in
 * `src/proxy.ts`, the sidebar has never offered it to a teacher, and the room a
 * teacher belongs to is shown to them on My Profile.
 */
/**
 * The office — or a written role with `needed` on Rooms: Read to look at the
 * rooms and their history, Write to change them and who is in them.
 */
async function requireOfficeUser(
  needed: AccessLevel = "read",
): Promise<AuthUser | null> {
  return officeUser("rooms", needed);
}

/** What a teacher is told when they reach for the room register. */
const OFFICE_ONLY = "Only the office can change who is in a room.";

function parse(
  input: unknown,
):
  | { ok: true; data: RoomFormInput }
  | { ok: false; error: string; fieldErrors?: Record<string, string> } {
  const result = roomFormSchema.safeParse(input);
  if (!result.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join(".");
      if (key && !fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors,
    };
  }
  return { ok: true, data: result.data };
}

export async function listRoomsAction(
  input: unknown,
): Promise<PageResult<RoomListItem>> {
  const user = await requireOfficeUser();
  if (!user)
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };
  const query = roomListQuerySchema.parse(input ?? {});
  return listRooms(query);
}

export async function listRoomHistoryAction(
  input: unknown,
): Promise<PageResult<RoomHistoryRow>> {
  const user = await requireOfficeUser();
  if (!user)
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };
  const query = roomHistoryQuerySchema.parse(input ?? {});
  return getAssignmentHistory(query);
}

/** All matching rooms (no pagination) — for CSV export. */
export async function exportRoomsAction(
  input: unknown,
): Promise<RoomListItem[]> {
  const user = await requireOfficeUser();
  if (!user) return [];
  const base = roomListQuerySchema.parse(input ?? {});
  const result = await listRooms({ ...base, page: 1, pageSize: 5000 });
  return result.items;
}

export async function createRoomAction(input: unknown): Promise<ActionResult> {
  /* Creating is Admin on Rooms for a written role; Write edits and assigns. */
  const user = await requireOfficeUser("admin");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const parsed = parse(input);
  if (!parsed.ok) return parsed;
  const id = await createRoom(parsed.data, user.id);
  revalidatePath(ROUTES.schoolAdmin.rooms);
  return { ok: true, id };
}

export async function updateRoomAction(
  id: number,
  input: unknown,
): Promise<ActionResult> {
  const user = await requireOfficeUser("write");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const parsed = parse(input);
  if (!parsed.ok) return parsed;
  const ok = await updateRoom(id, parsed.data, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that room. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.rooms);
  revalidatePath(ROUTES.schoolAdmin.roomDetail(id));
  return { ok: true, id };
}

/** Everyone the room's pickers can offer — the whole school, both lists. */
export async function roomMemberOptionsAction(): Promise<{
  students: { id: number; name: string | null }[];
  staff: { id: number; name: string | null }[];
}> {
  const user = await requireOfficeUser();
  if (!user) return { students: [], staff: [] };
  return roomMemberOptions();
}

/**
 * Set who is in a room, from the room's own screen.
 *
 * Each list, when sent, is the whole list: what arrives is who is in the room
 * afterwards. A child moves out of whichever room of the same kind they were
 * in; staff keep their other rooms.
 */
export async function setRoomMembersAction(
  input: unknown,
): Promise<ActionResult> {
  const user = await requireOfficeUser("write");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const parsed = roomMembersSchema.safeParse(input);
  if (!parsed.success) {
    /* The schema's own words when it has them — "choose who belongs in this
       room" is no answer to a list that was too long to accept. */
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ?? "Choose who belongs in this room.",
    };
  }
  const result = await setRoomMembers(parsed.data, user);
  if (!result.ok)
    return {
      ok: false,
      error:
        result.error ??
        "We could not find that room. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.rooms);
  revalidatePath(ROUTES.schoolAdmin.roomDetail(parsed.data.room_id));
  return { ok: true, id: parsed.data.room_id };
}

export async function deactivateRoomAction(id: number): Promise<ActionResult> {
  const user = await requireOfficeUser("admin");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const ok = await deactivateRoom(id, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that room. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.rooms);
  return { ok: true };
}

export async function activateRoomAction(id: number): Promise<ActionResult> {
  const user = await requireOfficeUser("admin");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const ok = await activateRoom(id, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that room. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.rooms);
  return { ok: true };
}
