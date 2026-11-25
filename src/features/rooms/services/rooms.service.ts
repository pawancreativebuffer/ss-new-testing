import "server-only";

/**
 * Rooms business logic — maps rows to DTOs (room-type label, age range, assigned-student
 * count) and orchestrates create/update/deactivate/activate with the audit log. Reproduces
 * the legacy `RoomController` (CLAUDE.md §4).
 */
import { OFFICE_ROLES, ROOM_TYPE, type Role } from "@/config/constants";
import { iso, num } from "@/lib/serialize";
import { logActivity } from "@/server/audit";
import { auditDiff, type FieldChange } from "@/server/audit/diff";
import { officeCan } from "@/server/rbac/access";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as repo from "@/server/repositories/rooms.repository";
import * as studentsRepo from "@/server/repositories/students.repository";
import { cleanField, onlyGiven } from "@/server/write-data";
import type { AuthUser } from "@/types";

import type {
  RoomFormInput,
  RoomHistoryQuery,
  RoomListQuery,
  RoomMembersInput,
} from "../schemas";
import type { RoomDetail, RoomHistoryRow, RoomListItem } from "../types";

const clean = cleanField;
/** A sent-but-empty age is `null`; an absent one stays absent. */
const bi = (v: number | null | undefined): bigint | null | undefined =>
  v === undefined ? undefined : v === null ? null : BigInt(v);

function roomTypeLabel(roomType: number): string {
  return roomType === 1 ? "Full Time" : "Part Time";
}

/** "{sy}yr {sm}mo - {ey}yr {em}mo" when all four parts are present (legacy format). */
/**
 * The age band a room is for, written out.
 *
 * Every part used to be required, so a room set to "6 to 12 years" — years
 * typed, months left alone, which is how anybody fills this in — came back with
 * no band at all and the record read "Not set" right after it was saved. A
 * missing month is nought months, and it is left out of the words entirely
 * unless it says something.
 */
function ageRange(
  sy: bigint | number | null,
  sm: bigint | number | null,
  ey: bigint | number | null,
  em: bigint | number | null,
): string | null {
  const n = (v: bigint | number | null) => (v == null ? null : Number(v));
  const [startYears, startMonths, endYears, endMonths] = [
    n(sy),
    n(sm),
    n(ey),
    n(em),
  ];
  if (
    startYears == null &&
    startMonths == null &&
    endYears == null &&
    endMonths == null
  ) {
    return null;
  }

  const side = (years: number | null, months: number | null) =>
    months ? `${years ?? 0}yr ${months}mo` : `${years ?? 0}yr`;

  return `${side(startYears, startMonths)} - ${side(endYears, endMonths)}`;
}

type RoomRow = NonNullable<Awaited<ReturnType<typeof repo.findRoom>>>;

function writeData(input: RoomFormInput) {
  return {
    name: input.name.trim(),
    room_type: input.room_type,
    capacity: clean(input.capacity),
    start_year: bi(input.start_year),
    start_month: bi(input.start_month),
    end_year: bi(input.end_year),
    end_month: bi(input.end_month),
  };
}

/* ----------------------------------- reads ----------------------------------- */

export async function listRooms(
  query: RoomListQuery,
  /**
   * Restrict the answer to these rooms — the teacher scope. `undefined` is the
   * whole school (the office); `[]` is a teacher with no room, who gets none.
   */
  roomIds?: number[],
): Promise<PageResult<RoomListItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const { rows, total } = await repo.listRooms(
    { search: query.search, view: query.view, roomIds },
    page,
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );

  const counts = await repo.assignedCounts(rows.map((r) => r.id));
  const items: RoomListItem[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    room_type: r.room_type,
    room_type_label: roomTypeLabel(r.room_type),
    age_range: ageRange(r.start_year, r.start_month, r.end_year, r.end_month),
    assigned_students: counts.get(r.id) ?? 0,
    capacity: r.capacity,
    is_active: r.deleted_at == null,
  }));
  return pageResult(items, total, page);
}

export async function getRoom(id: number): Promise<RoomDetail | null> {
  const room: RoomRow | null = await repo.findRoom(id);
  if (!room) return null;

  const [students, teachers] = await Promise.all([
    repo.roomStudents(id),
    repo.roomTeachers(id),
  ]);

  return {
    id: room.id,
    name: room.name,
    room_type: room.room_type,
    room_type_label: roomTypeLabel(room.room_type),
    capacity: room.capacity,
    start_year: num(room.start_year),
    start_month: num(room.start_month),
    end_year: num(room.end_year),
    end_month: num(room.end_month),
    age_range: ageRange(
      room.start_year,
      room.start_month,
      room.end_year,
      room.end_month,
    ),
    is_active: room.deleted_at == null,
    students,
    teachers,
  };
}

/**
 * Everyone who could be put in a room, for the pickers on its own screen.
 *
 * The whole school both times: a room is filled from the people the school has,
 * and a child already in another room is exactly who somebody is moving.
 */
export async function roomMemberOptions(): Promise<{
  students: { id: number; name: string | null }[];
  staff: { id: number; name: string | null }[];
}> {
  const [students, staff] = await Promise.all([
    repo.studentOptions(),
    repo.staffOptions(),
  ]);
  return { students, staff };
}

/**
 * Set who is in a room.
 *
 * Until now a room was filled from the other end — a child's own record, a
 * member of staff's own record — so filling a new room meant opening thirty
 * children one at a time. This is the same assignment, made from the room.
 */
export async function setRoomMembers(
  input: RoomMembersInput,
  user: AuthUser,
): Promise<{ ok: boolean; error?: string; status?: number }> {
  /*
   * Asked here as well as at the door.
   *
   * The action is the door and it now asks for the office, but this is the
   * function that moves children between rooms, and the room a child is in is
   * what every other scope in the product is derived from — so it answers the
   * question itself rather than trusting whoever called it. It took a user and
   * used it only to stamp the audit row.
   */
  if (
    !OFFICE_ROLES.includes(user.role as Role) &&
    !(await officeCan(user, "rooms", "write"))
  ) {
    return {
      ok: false,
      error: "Only the office can change who is in a room.",
      /* A refusal, not a missing room — the route answered every failure with
         404, which told a teacher the room does not exist. */
      status: 403,
    };
  }

  const room = await repo.findRoom(input.room_id);
  if (!room || room.deleted_at != null) {
    return {
      ok: false,
      error: "We could not find that room. It may have been removed.",
    };
  }
  /* Who was in it before, to say who joined and who left. */
  const membersBefore = {
    kids: input.kid_ids
      ? (await repo.roomStudents(input.room_id)).map((k) => k.id)
      : [],
    teachers: input.teacher_ids
      ? (await repo.roomTeachers(input.room_id)).map((t) => t.id)
      : [],
  };

  if (input.kid_ids) {
    /*
     * A part-time room is joined from somewhere, so there has to be a
     * somewhere.
     *
     * The same rule the student's own form keeps, kept here too — a room can be
     * filled from either end, and a child put into an after-school group while
     * belonging to no room of their own has no teacher, no attendance and
     * nobody to notify. The names are said out loud: "three students" would
     * leave whoever is filling the room to guess which three.
     */
    if (room.room_type === ROOM_TYPE.PART_TIME && input.kid_ids.length > 0) {
      const rooms = await studentsRepo.roomMapForKids(input.kid_ids);
      const homeless = input.kid_ids.filter((kidId) => !rooms.get(kidId)?.full);
      if (homeless.length > 0) {
        const names = await studentsRepo.kidNames(homeless);
        const listed = homeless
          .map((kidId) => names.get(kidId) ?? `Student ${kidId}`)
          .join(", ");
        return {
          ok: false,
          error: `Give ${listed} a full-time room first — a part-time room is joined from their own room.`,
        };
      }
    }

    await repo.setRoomStudents(input.room_id, input.kid_ids, user.id);
  }
  if (input.teacher_ids) {
    await repo.setRoomTeachers(input.room_id, input.teacher_ids, user.id);
  }

  /* Counts, not names: the roster is read on the room itself. */
  const memberChange = (
    label: string,
    before: number[],
    after: number[],
  ): FieldChange[] => {
    const added = after.filter((id) => !before.includes(id)).length;
    const removed = before.filter((id) => !after.includes(id)).length;
    if (added === 0 && removed === 0) return [];
    return [
      {
        field: label.toLowerCase(),
        label,
        from: String(before.length),
        to: `${after.length} (${added} added, ${removed} removed)`,
      },
    ];
  };
  const fields: FieldChange[] = [
    ...(input.kid_ids
      ? memberChange(
          "Students",
          membersBefore.kids,
          (await repo.roomStudents(input.room_id)).map((k) => k.id),
        )
      : []),
    ...(input.teacher_ids
      ? memberChange(
          "Staff",
          membersBefore.teachers,
          (await repo.roomTeachers(input.room_id)).map((t) => t.id),
        )
      : []),
  ];
  await logActivity({
    actorId: user.id,
    model: "Room",
    modelId: input.room_id,
    action: "updated",
    changes: { fields },
  });
  return { ok: true };
}

export async function getAssignmentHistory(
  query: RoomHistoryQuery,
): Promise<PageResult<RoomHistoryRow>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const { rows, total } = await repo.listAssignmentHistory(
    { search: query.search, roomId: query.room },
    page,
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );

  const [roomNames, kidNames, userNames] = await Promise.all([
    repo.roomNames(rows.map((r) => Number(r.room_id ?? 0))),
    repo.kidNames(rows.map((r) => Number(r.user_id ?? 0))),
    repo.userNames(
      rows.flatMap((r) => [Number(r.added_by ?? 0), Number(r.deleted_by ?? 0)]),
    ),
  ]);

  const items: RoomHistoryRow[] = rows.map((r) => ({
    id: r.id,
    room_name: r.room_id ? (roomNames.get(Number(r.room_id)) ?? null) : null,
    student_name: r.user_id ? (kidNames.get(Number(r.user_id)) ?? null) : null,
    assigned_on: iso(r.created_at),
    assigned_by: r.added_by
      ? (userNames.get(Number(r.added_by)) ?? null)
      : null,
    removed_on: iso(r.deleted_at),
    removed_by: r.deleted_by
      ? (userNames.get(Number(r.deleted_by)) ?? null)
      : null,
  }));

  return pageResult(items, total, page);
}

/** Room options for the history filter (all rooms, incl. inactive). */
export async function roomFilterOptions() {
  return repo.allRoomOptions();
}

/* ----------------------------------- writes ---------------------------------- */

export async function createRoom(
  input: RoomFormInput,
  actorId: number | null,
): Promise<number> {
  const id = await repo.createRoom({
    ...writeData(input),
    /* A new room with nothing said is Full Time, as it always was. */
    room_type: input.room_type ?? 1,
    status: 1,
    added_by: actorId ?? 0,
  });
  await logActivity({
    actorId,
    model: "Room",
    modelId: id,
    action: "created",
    changes: { name: input.name },
  });
  return id;
}

export async function updateRoom(
  id: number,
  input: RoomFormInput,
  actorId: number | null,
): Promise<boolean> {
  const existing = await repo.findRoom(id);
  if (!existing) return false;
  /* Only what this save carried — a rename used to clear the capacity and the
     whole age band with it. */
  const update = onlyGiven(writeData(input));
  await repo.updateRoom(id, update);
  await logActivity({
    actorId,
    model: "Room",
    modelId: id,
    action: "updated",
    changes: {
      fields: auditDiff(
        existing as unknown as Record<string, unknown>,
        update as Record<string, unknown>,
      ),
    },
  });
  return true;
}

export async function deactivateRoom(
  id: number,
  actorId: number | null,
): Promise<boolean> {
  const existing = await repo.findRoom(id);
  if (!existing) return false;
  await repo.deactivateRoom(id, actorId);
  await logActivity({ actorId, model: "Room", modelId: id, action: "deleted" });
  return true;
}

export async function activateRoom(
  id: number,
  actorId: number | null,
): Promise<boolean> {
  const existing = await repo.findRoom(id);
  if (!existing) return false;
  await repo.activateRoom(id);
  await logActivity({
    actorId,
    model: "Room",
    modelId: id,
    action: "restored",
  });
  return true;
}
