import "server-only";

import { ROLE, ROLE_LABEL, ROOM_TYPE, type Role } from "@/config/constants";
import { fromAllowlist } from "@/lib/allowlist";
import { likeTerm } from "@/lib/like-term";
import { db } from "@/server/db";
import type { ListCursor } from "@/features/students/lib/list-cursor";
/**
 * Data access for Students (Kids) — Prisma queries against the legacy `kids`,
 * `kid_second_parents`, `room_kids`, `rooms`, and `teachers` tables (CLAUDE.md §6).
 * Business rules (form_status, guardian sync, audit) live in the service; this layer
 * only talks to the database.
 */
import { Prisma } from "@/generated/prisma/client";

import { notDeleted, type PageParams, type SortParams } from "./_shared";
import { dateAt } from "./attendance.repository";

export interface KidListFilters {
  search?: string;
  disease?: string;
  gender?: string;
  status?: number;
  /** Today's attendance filter (legacy `attendance_status`). */
  attendanceStatus?: "present" | "absent";
  /** Date (YYYY-MM-DD) the attendance filter is evaluated against. */
  attendanceDate?: string;
  /**
   * Restrict the list to this set of kid ids (legacy non-admin teacher room scope). Left
   * `undefined` for admins/school-admins (no restriction); an empty array shows nobody.
   */
  restrictKidIds?: number[];
}

/** Sentinel the "Non Specific" filter option sends (legacy filters null/empty values). */
const NONE = "non-specific";

/** The two kinds of room — see `ROOM_TYPE` for what they mean. */
export const FULL_TIME = ROOM_TYPE.FULL_TIME;
export const PART_TIME = ROOM_TYPE.PART_TIME;

/** The rooms a child is in now, one of each kind. */
export interface KidRooms {
  full: { id: number; name: string } | null;
  part: { id: number; name: string } | null;
}

/** Raw WHERE conditions for the list (shared by the id query + count). */
function listConditions(filters: KidListFilters): Prisma.Sql {
  const conditions: Prisma.Sql[] = [Prisma.sql`deleted_at IS NULL`];
  if (filters.disease) {
    conditions.push(
      filters.disease === NONE
        ? Prisma.sql`(disease IS NULL OR disease = '')`
        : Prisma.sql`disease = ${filters.disease}`,
    );
  }
  if (filters.gender) {
    conditions.push(
      filters.gender === NONE
        ? Prisma.sql`(gender IS NULL OR gender = '')`
        : Prisma.sql`gender = ${filters.gender}`,
    );
  }
  if (filters.status !== undefined) {
    conditions.push(Prisma.sql`status = ${filters.status}`);
  }
  if (filters.search) {
    conditions.push(
      Prisma.sql`LOWER(name) LIKE ${`%${likeTerm(filters.search.toLowerCase())}%`}`,
    );
  }
  // Teacher room scope (legacy KidsController): limit to the teacher's roster; an empty
  // set resolves to a never-true predicate so the list shows nothing.
  if (filters.restrictKidIds !== undefined) {
    conditions.push(
      filters.restrictKidIds.length
        ? Prisma.sql`id IN (${Prisma.join(filters.restrictKidIds.map((id) => BigInt(id)))})`
        : Prisma.sql`1 = 0`,
    );
  }
  // Today's attendance filter (legacy KidsController): present = has a present row today;
  // absent = no present row today (no row, or a non-present status).
  if (filters.attendanceStatus && filters.attendanceDate) {
    const present = Prisma.sql`EXISTS (SELECT 1 FROM attendances a WHERE a.kid_id = kids.id AND a.date = ${filters.attendanceDate} AND a.status = 1 AND a.deleted_at IS NULL)`;
    conditions.push(
      filters.attendanceStatus === "present"
        ? present
        : Prisma.sql`NOT ${present}`,
    );
  }
  return Prisma.join(conditions, " AND ");
}

/**
 * Build the ORDER BY clause. Defaults to LAST NAME ascending — matching the legacy
 * `orderByRaw('SUBSTRING_INDEX(kids.name, " ", -1) asc')` — but honors a user column sort
 * over the allowlisted, DB-backed columns (name, guardian contact).
 */
function listOrderBy(sort?: SortParams): Prisma.Sql {
  const dir = Prisma.raw(sort?.sortDir === "desc" ? "DESC" : "ASC");
  const map: Record<string, Prisma.Sql> = {
    /* `COALESCE` so the order is the very comparison a cursor makes — see
       `afterCursor`. A child with no name sorts where an empty one would,
       which is where `NULL` already sorted. */
    name: Prisma.sql`COALESCE(name, '') ${dir}, id ${dir}`,
    guardian: Prisma.sql`guardian_phone_number ${dir}, name ASC`,
  };
  // The map's own keys only — `fromAllowlist` says why.
  const chosen = fromAllowlist(map, sort?.sortBy);
  return chosen ?? Prisma.sql`SUBSTRING_INDEX(name, ' ', -1) ASC, name ASC`;
}

/**
 * List kids for one page. Ordered by the requested column sort (allowlisted) or, by
 * default, last name ascending. The page of ids is selected with raw SQL, then hydrated
 * via the ORM (Prisma `orderBy` can't express the default last-name ordering).
 */
/**
 * The rows after a cursor, in the name order — `name, id`, either direction.
 *
 * Exactly the comparison `listOrderBy` sorts by, row for row: anything this
 * lets through comes after the cursor in that order, and nothing that comes
 * after it is kept out, so a page never repeats a child or skips one.
 */
function afterCursor(cursor: ListCursor, sort?: SortParams): Prisma.Sql {
  const name = Prisma.sql`COALESCE(name, '')`;
  return sort?.sortDir === "desc"
    ? Prisma.sql`(${name} < ${cursor.name} OR (${name} = ${cursor.name} AND id < ${cursor.id}))`
    : Prisma.sql`(${name} > ${cursor.name} OR (${name} = ${cursor.name} AND id > ${cursor.id}))`;
}

export async function listKids(
  filters: KidListFilters,
  page: PageParams,
  sort?: SortParams,
  /**
   * Where to start, for a list that grows on scroll.
   *
   * Only the name order has one — it is the order the app reads, and it ends
   * on the id, so every row has a single place to resume after. Any other
   * order, and the portal's numbered pages, go by offset as before.
   */
  cursor?: ListCursor | null,
) {
  const where = listConditions(filters);
  const orderBy = listOrderBy(sort);
  const keyset = cursor && sort?.sortBy === "name";
  const offset = keyset ? 0 : (page.page - 1) * page.pageSize;
  const after = keyset
    ? Prisma.sql` AND ${afterCursor(cursor, sort)}`
    : Prisma.empty;

  const idRows = await db.$queryRaw<{ id: bigint }[]>(
    Prisma.sql`SELECT id FROM kids WHERE ${where}${after} ORDER BY ${orderBy} LIMIT ${page.pageSize} OFFSET ${offset}`,
  );
  const countRows = await db.$queryRaw<{ total: bigint }[]>(
    Prisma.sql`SELECT COUNT(*) AS total FROM kids WHERE ${where}`,
  );
  const total = Number(countRows[0]?.total ?? 0);

  const ids = idRows.map((r) => BigInt(r.id));
  if (ids.length === 0) return { rows: [], total };

  // Hydrate full rows, then restore the raw-query order.
  const unordered = await db.kids.findMany({ where: { id: { in: ids } } });
  const byId = new Map(unordered.map((k) => [k.id, k]));
  const rows = ids
    .map((id) => byId.get(id))
    .filter((k): k is NonNullable<typeof k> => k != null);
  return { rows, total };
}

export function findKid(id: number) {
  return db.kids.findFirst({ where: { id: BigInt(id), ...notDeleted } });
}

/** Whether a non-deleted kid already uses this Matrix Score (optionally excluding one). */
export async function admissionNumberExists(
  admissionNumber: string,
  exceptKidId?: number,
): Promise<boolean> {
  const row = await db.kids.findFirst({
    where: {
      admission_number: admissionNumber,
      deleted_at: null,
      ...(exceptKidId ? { id: { not: BigInt(exceptKidId) } } : {}),
    },
    select: { id: true },
  });
  return row !== null;
}

export interface KidAttendanceTimes {
  intime: string | null;
  outtime: string | null;
}

/** Map of kidId → today's check-in/out times (legacy "Check In / Out" column). */
export async function attendanceTimesForKids(
  kidIds: number[],
  date: string,
): Promise<Map<number, KidAttendanceTimes>> {
  const map = new Map<number, KidAttendanceTimes>();
  if (kidIds.length === 0) return map;
  const rows = await db.attendances.findMany({
    where: {
      kid_id: { in: kidIds.map((k) => BigInt(k)) },
      date: dateAt(date),
      deleted_at: null,
    },
    select: { kid_id: true, intime: true, outtime: true },
    orderBy: { id: "desc" },
  });
  for (const r of rows) {
    const kid = Number(r.kid_id);
    if (!map.has(kid)) {
      map.set(kid, { intime: r.intime ?? null, outtime: r.outtime ?? null });
    }
  }
  return map;
}

export function guardiansByKid(id: number) {
  return db.kid_second_parents.findMany({
    where: { kid_id: BigInt(id), deleted_at: null },
    orderBy: [{ is_primary: "desc" }, { id: "asc" }],
  });
}

/** A single active guardian row (for the per-parent delete). */
export function findGuardian(id: number) {
  return db.kid_second_parents.findFirst({ where: { id, deleted_at: null } });
}

/** Count of a kid's active guardians (guards the "last parent" rule on delete). */
export function countActiveGuardians(kidId: number): Promise<number> {
  return db.kid_second_parents.count({
    where: { kid_id: BigInt(kidId), deleted_at: null },
  });
}

/** Soft-delete one guardian (legacy `deleteParent` → `KidSecondParent::delete()`). */
export async function softDeleteGuardian(id: number): Promise<void> {
  await db.kid_second_parents.update({
    where: { id },
    data: { deleted_at: new Date() },
  });
}

/**
 * Let go of the parent links a child no longer has.
 *
 * A family lives in two tables. The portal writes `kid_second_parents`; the
 * parent app signs in against `kid_parents`, which the legacy portal wrote and
 * which nothing here creates — so taking a parent off a child used to mark one
 * row and leave the other standing. The parent disappeared from the office's
 * screen and kept the child in their own app: still listed as theirs, still
 * sent the notes, the documents and the incident reports. For records about
 * children that is not a stale row, it is somebody reading what is no longer
 * theirs to read.
 *
 * `keepUserIds` is who the child still has. Everyone else is let go of.
 */
export async function syncParentLinks(
  kidId: number,
  keepUserIds: number[],
): Promise<number> {
  const keep = [...new Set(keepUserIds.filter((id) => id > 0))];
  const { count } = await db.kid_parents.updateMany({
    where: {
      kid_id: BigInt(kidId),
      deleted_at: null,
      ...(keep.length > 0
        ? { parent_user_id: { notIn: keep.map((id) => BigInt(id)) } }
        : {}),
    },
    data: { deleted_at: new Date() },
  });
  return count;
}

/** The `user_id` of every guardian a child still has on file. */
export async function guardianUserIds(kidId: number): Promise<number[]> {
  const rows = await db.kid_second_parents.findMany({
    where: { kid_id: BigInt(kidId), deleted_at: null, user_id: { not: null } },
    select: { user_id: true },
  });
  return [...new Set(rows.map((r) => Number(r.user_id)).filter(Boolean))];
}

/** Active medications (soft-deleted excluded) — used to seed the edit form. */
export function medicationsByKid(id: number) {
  return db.kid_medications.findMany({
    where: { kid_id: id, deleted_at: null },
    orderBy: { id: "asc" },
  });
}

/**
 * Every medication row on file, the ones taken off the record included.
 *
 * For reading only — a record that says what a child *used* to be given. The
 * live list (`medicationsByKid`) is what any form sends back.
 *
 * This used to fabricate medications out of the day's log rows whenever there
 * were more logs than medications, "for 1:1 parity with the Medication Logs
 * page". The parity was not real: those rows carried **log** ids in the id
 * field, so anything that sent them back was writing to a medication that never
 * existed — which is how one medicine turned into four on a record that had
 * simply been saved four times. The logs page shows logs; this shows
 * medications.
 */
export function medicationsByKidAll(id: number) {
  return db.kid_medications.findMany({
    where: { kid_id: id },
    orderBy: { id: "asc" },
  });
}

export function physiciansByKid(id: number) {
  return db.kid_physicians.findMany({
    where: { kid_id: id, deleted_at: null },
    orderBy: { id: "asc" },
  });
}

/**
 * A row on its way into `kid_medications` / `kid_physicians`, with the id of the
 * row it already is when it is not new.
 */
type WithId<T> = T & { id?: number };

/**
 * The child's medications, matched up rather than thrown away and rebuilt.
 *
 * Both lists used to be replaced wholesale on every save: soft-delete
 * everything, insert it all again. The record looked right afterwards, but each
 * medication came back with a **new id**, and the day's medication log is keyed
 * on that id — so a student saved four times grew four log lines for one
 * medicine, three of them pointing at rows that no longer exist.
 *
 * The portal never did this. It matches by id — a row that came back is
 * updated in place, one that did not is removed, and anything without an id is
 * new — which is what this does, and why a medication keeps its id (and its
 * log) for as long as the school keeps the medication.
 *
 * A pending log belonging to a medication that has just been taken off the
 * record goes with it: there is nothing left to give, and leaving it would put
 * a dead line on today's sheet. Logs already marked given are left alone —
 * they are the record of something that happened.
 */
export async function reconcileMedications(
  kidId: number,
  rows: WithId<Prisma.kid_medicationsCreateManyInput>[],
) {
  const now = new Date();
  const kept = rows
    .map((row) => row.id)
    .filter((id): id is number => typeof id === "number");

  // Only rows that are really this child's — an id from anywhere else is not
  // one this call may write to.
  const live = await db.kid_medications.findMany({
    where: { kid_id: kidId, deleted_at: null },
    select: { id: true },
  });
  const liveIds = new Set(live.map((row) => Number(row.id)));
  const keptHere = kept.filter((id) => liveIds.has(id));
  const removed = [...liveIds].filter((id) => !keptHere.includes(id));

  await db.$transaction([
    ...rows
      .filter((row) => row.id !== undefined && liveIds.has(row.id))
      .map(({ id, ...data }) =>
        db.kid_medications.updateMany({
          where: { id: BigInt(id as number), kid_id: kidId, deleted_at: null },
          data: { ...data, updated_at: now },
        }),
      ),
    ...(removed.length
      ? [
          db.kid_medications.updateMany({
            where: { id: { in: removed.map((id) => BigInt(id)) } },
            data: { deleted_at: now },
          }),
          db.kid_medication_logs.updateMany({
            where: {
              medication_id: { in: removed },
              status: 0,
              deleted_at: null,
            },
            data: { deleted_at: now },
          }),
        ]
      : []),
    ...(() => {
      const fresh = rows
        .filter((row) => row.id === undefined || !liveIds.has(row.id))
        .map(({ id: _id, ...data }) => data);
      return fresh.length
        ? [db.kid_medications.createMany({ data: fresh })]
        : [];
    })(),
  ]);
}

/** The same matching for physicians — see `reconcileMedications`. */
export async function reconcilePhysicians(
  kidId: number,
  rows: WithId<Prisma.kid_physiciansCreateManyInput>[],
) {
  const now = new Date();
  const live = await db.kid_physicians.findMany({
    where: { kid_id: kidId, deleted_at: null },
    select: { id: true },
  });
  const liveIds = new Set(live.map((row) => Number(row.id)));
  const kept = rows
    .map((row) => row.id)
    .filter((id): id is number => typeof id === "number" && liveIds.has(id));
  const removed = [...liveIds].filter((id) => !kept.includes(id));

  await db.$transaction([
    ...rows
      .filter((row) => row.id !== undefined && liveIds.has(row.id))
      .map(({ id, ...data }) =>
        db.kid_physicians.updateMany({
          where: { id: BigInt(id as number), kid_id: kidId, deleted_at: null },
          data: { ...data, updated_at: now },
        }),
      ),
    ...(removed.length
      ? [
          db.kid_physicians.updateMany({
            where: { id: { in: removed.map((id) => BigInt(id)) } },
            data: { deleted_at: now },
          }),
        ]
      : []),
    ...(() => {
      const fresh = rows
        .filter((row) => row.id === undefined || !liveIds.has(row.id))
        .map(({ id: _id, ...data }) => data);
      return fresh.length
        ? [db.kid_physicians.createMany({ data: fresh })]
        : [];
    })(),
  ]);
}

/**
 * The rooms a child is in now, one of each kind.
 *
 * A child belongs to one full-time room and, optionally, one part-time room —
 * a therapy or an after-school group they join from their own room. Both are
 * rows in `room_kids`; which is which is the room's own `room_type` (1 = full
 * time, 0 = part time), exactly as the legacy portal reads it.
 *
 * Newest link of each kind wins: older data carries more than one, and the last
 * one written is the one both live apps show.
 */
export async function roomMapForKids(
  kidIds: number[],
): Promise<Map<number, KidRooms>> {
  const result = new Map<number, KidRooms>();
  if (kidIds.length === 0) return result;

  const links = await db.room_kids.findMany({
    where: { user_id: { in: kidIds.map((k) => BigInt(k)) }, deleted_at: null },
    select: { user_id: true, room_id: true },
    orderBy: { id: "desc" },
  });
  if (links.length === 0) return result;

  const roomIds = [
    ...new Set(links.map((l) => Number(l.room_id)).filter(Boolean)),
  ];
  const rooms = await db.rooms.findMany({
    where: { id: { in: roomIds }, deleted_at: null },
    select: { id: true, name: true, room_type: true },
  });
  const roomById = new Map(rooms.map((r) => [r.id, r]));

  for (const link of links) {
    const kidId = Number(link.user_id);
    const room = roomById.get(Number(link.room_id));
    if (!room) continue;

    const current = result.get(kidId) ?? { full: null, part: null };
    const slot = room.room_type === PART_TIME ? "part" : "full";
    if (!current[slot]) {
      current[slot] = { id: room.id, name: room.name };
      result.set(kidId, current);
    }
  }
  return result;
}

/** Map of kidId → name — for messages that have to name the children. */
export async function kidNames(ids: number[]): Promise<Map<number, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const rows = await db.kids.findMany({
    where: { id: { in: unique.map((id) => BigInt(id)) } },
    select: { id: true, name: true },
  });
  return new Map(rows.map((k) => [Number(k.id), k.name ?? ""]));
}

/** Map of teacherId → name. */
export async function teacherNames(
  ids: number[],
): Promise<Map<number, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const rows = await db.teachers.findMany({
    where: { id: { in: unique.map((i) => BigInt(i)) } },
    select: { id: true, name: true },
  });
  return new Map(rows.map((t) => [Number(t.id), t.name ?? ""]));
}

export async function createKid(data: Prisma.kidsUncheckedCreateInput) {
  const kid = await db.kids.create({ data, select: { id: true } });
  return Number(kid.id);
}

export function updateKid(id: number, data: Prisma.kidsUncheckedUpdateInput) {
  return db.kids.update({ where: { id: BigInt(id) }, data });
}

export function softDeleteKid(id: number, actorId: number | null) {
  return db.kids.update({
    where: { id: BigInt(id) },
    data: {
      deleted_at: new Date(),
      deleted_by: actorId === null ? null : BigInt(actorId),
    },
  });
}

/** Replace a kid's guardians: soft-delete the current set, then insert the new one. */
export async function replaceGuardians(
  kidId: number,
  guardians: Prisma.kid_second_parentsCreateManyInput[],
) {
  await db.$transaction([
    db.kid_second_parents.updateMany({
      where: { kid_id: BigInt(kidId), deleted_at: null },
      data: { deleted_at: new Date() },
    }),
    ...(guardians.length
      ? [db.kid_second_parents.createMany({ data: guardians })]
      : []),
  ]);
}

/** The `teachers.id` behind a login user — for the "assigned to whoever added them" rule. */
export async function teacherIdForUser(userId: number): Promise<number | null> {
  const row = await db.teachers.findFirst({
    where: { user_id: userId, deleted_at: null },
    select: { id: true },
    orderBy: { id: "desc" },
  });
  return row ? Number(row.id) : null;
}

/** Link the kid record to its own login account and to the primary parent. */
export function setKidAccounts(
  kidId: number,
  userId: number | null,
  parentId: number | null,
) {
  return db.kids.update({
    where: { id: BigInt(kidId) },
    data: {
      // `kids.user_id` is a VarChar holding the numeric id (legacy schema)…
      user_id: userId === null ? null : String(userId),
      // …while `parent_id` beside it is a real BigInt. Passing a plain number
      // type-checks and then fails at runtime in the driver, which is how this
      // slipped through: "Expected BigInt or Null, provided Int."
      parent_id: parentId === null ? null : BigInt(parentId),
    },
  });
}

/**
 * The `user_id` already recorded for each guardian of a kid, keyed by email.
 *
 * `replaceGuardians` soft-deletes the current rows and inserts new ones, so
 * without this an edit would drop the link between a parent's login and their
 * child — the parent keeps the account and silently loses the child.
 */
export async function guardianUserIdsByEmail(
  kidId: number,
): Promise<Map<string, number>> {
  const rows = await db.kid_second_parents.findMany({
    where: { kid_id: BigInt(kidId), deleted_at: null },
    select: { email: true, user_id: true },
  });
  const out = new Map<string, number>();
  for (const row of rows) {
    const email = row.email?.trim().toLowerCase();
    if (email && row.user_id) out.set(email, Number(row.user_id));
  }
  return out;
}

/** Assign a kid to a full-time room (soft-deletes prior links, then links the new room). */
/**
 * Puts a child in a room of one kind, leaving the other kind alone.
 *
 * This used to clear *every* live link and write one — so saving an edit from
 * the app dropped the child's part-time room without anybody asking it to. The
 * legacy portal only ever replaces links of the kind being set
 * (`where rooms.room_type = 1`), and so does this.
 *
 * `roomId === null` means "take them out of that kind of room".
 */
export async function setKidRoomOfType(
  kidId: number,
  roomId: number | null,
  roomType: typeof FULL_TIME | typeof PART_TIME,
  actorId: number | null,
) {
  const sameKind = await db.rooms.findMany({
    where: { room_type: roomType, deleted_at: null },
    select: { id: true },
  });
  const sameKindIds = sameKind.map((r) => BigInt(r.id));

  /*
   * A save that does not move the child does not touch the link.
   *
   * Every save used to close the current link and open a new one, even when the
   * room was the same — so the assignment history filled with moves that never
   * happened (one child, six "moved in / moved out" lines from six saves of an
   * unrelated field). The room a child is in is a fact about them; it changes
   * when somebody changes it.
   */
  const current =
    sameKindIds.length > 0
      ? await db.room_kids.findFirst({
          where: {
            user_id: BigInt(kidId),
            deleted_at: null,
            room_id: { in: sameKindIds },
          },
          orderBy: { id: "desc" },
          select: { room_id: true },
        })
      : null;
  if (
    roomId !== null &&
    current?.room_id != null &&
    Number(current.room_id) === roomId
  ) {
    return;
  }

  if (sameKindIds.length > 0) {
    await db.room_kids.updateMany({
      where: {
        user_id: BigInt(kidId),
        deleted_at: null,
        room_id: { in: sameKindIds },
      },
      data: {
        deleted_at: new Date(),
        deleted_by: actorId === null ? null : BigInt(actorId),
      },
    });
  }

  if (roomId !== null) {
    await db.room_kids.create({
      data: {
        room_id: BigInt(roomId),
        user_id: BigInt(kidId),
        added_by: actorId === null ? null : BigInt(actorId),
        // The day the child joined the room. Without it the history's
        // "Assigned on" column was blank on every row ever written here.
        created_at: new Date(),
      },
    });
  }
}

/** The `room_type` of a room, or null when there is no such room. */
export async function roomTypeOf(roomId: number): Promise<number | null> {
  const room = await db.rooms.findFirst({
    where: { id: roomId, deleted_at: null },
    select: { room_type: true },
  });
  return room?.room_type ?? null;
}

/** Map of userId → role label, for the legacy "Added by" column. */
export async function adderLabels(ids: number[]): Promise<Map<number, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const rows = await db.users.findMany({
    where: { id: { in: unique.map((i) => BigInt(i)) } },
    select: { id: true, role: true },
  });
  return new Map(
    rows.map((u) => [
      Number(u.id),
      u.role ? (ROLE_LABEL[u.role as Role] ?? "") : "",
    ]),
  );
}

/** Name of the user who added a record (detail "Added By"). */
export async function adderName(id: number): Promise<string | null> {
  if (!id) return null;
  const user = await db.users.findUnique({
    where: { id: BigInt(id) },
    select: { name: true },
  });
  return user?.name ?? null;
}

/** Options for the room dropdown (active full + part-time rooms). */
export async function roomOptions() {
  const rows = await db.rooms.findMany({
    where: { deleted_at: null, status: 1 },
    select: { id: true, name: true, room_type: true },
    orderBy: { name: "asc" },
  });
  /*
   * The kind travels with the option.
   *
   * A form has two room pickers — full time and part time — and without the
   * kind the client cannot tell which list a room belongs in. The label carries
   * it too, because the legacy portal writes it there and people read it.
   */
  return rows.map((r) => ({
    value: String(r.id),
    label: `${r.name} (${r.room_type === PART_TIME ? "Part Time" : "Full Time"})`,
    room_type: r.room_type,
  }));
}

/** Options for the assigned-teacher dropdown (active staff). */
export async function teacherOptions() {
  const rows = await db.teachers.findMany({
    where: { deleted_at: null, status: 1 },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return rows.map((t) => ({ value: String(t.id), label: t.name ?? "—" }));
}

/* ------------------------------ deleting a child ----------------------------- */

/**
 * The parent accounts attached to one child.
 *
 * Read *before* the child's links are removed — afterwards there is nothing
 * left to read them from. Both tables are consulted: `kid_second_parents` is
 * where the portal writes guardians, `kid_parents` is the legacy link the
 * parent app still logs in against.
 */
export async function parentUserIdsOfKid(kidId: number): Promise<number[]> {
  const [guardians, links] = await Promise.all([
    db.kid_second_parents.findMany({
      where: {
        kid_id: BigInt(kidId),
        deleted_at: null,
        user_id: { not: null },
      },
      select: { user_id: true },
    }),
    db.kid_parents.findMany({
      where: { kid_id: BigInt(kidId), deleted_at: null },
      select: { parent_user_id: true },
    }),
  ]);
  const ids = new Set<number>();
  for (const g of guardians) if (g.user_id != null) ids.add(Number(g.user_id));
  for (const l of links) ids.add(Number(l.parent_user_id));
  return [...ids];
}

/**
 * Everything that belongs to one child, taken away with them.
 *
 * Marked, not erased — a school has to be able to answer questions about a
 * child who has left, and every read of these tables filters `deleted_at`, so
 * marking one is enough to take it out of the app.
 *
 * The two queue tables are the exception, and they are not records: a queued
 * notification about a child who is gone would still try to go out.
 *
 * `kids`, `kid_second_parents` and the room link are handled by the service
 * around this (`softDeleteKid`, `replaceGuardians`, `setKidRoomOfType`).
 */
export async function cascadeDeleteKid(
  kidId: number,
  kidUserId: number | null,
  actorId: number | null,
): Promise<void> {
  const now = new Date();
  const big = BigInt(kidId);
  const byBig = actorId === null ? null : BigInt(actorId);
  const byInt = actorId;
  const live = { deleted_at: null } as const;

  await db.$transaction([
    // Marked, so the child's record can still be answered for.
    db.posts.updateMany({
      where: { kid_id: kidId, ...live },
      data: { deleted_at: now, deleted_by: byBig },
    }),
    db.attendances.updateMany({
      where: { kid_id: big, ...live },
      data: { deleted_at: now, deleted_by: byInt },
    }),
    db.attendance_quetions_answers.updateMany({
      where: { kid_id: big, ...live },
      data: { deleted_at: now },
    }),
    db.camp_registrations.updateMany({
      where: { kid_id: big, ...live },
      data: { deleted_at: now },
    }),
    db.conversation_group.updateMany({
      where: { kid_id: big, ...live },
      data: { deleted_at: now },
    }),
    db.incident_students.updateMany({
      where: { student_id: big, ...live },
      data: { deleted_at: now },
    }),
    db.kid_medications.updateMany({
      where: { kid_id: kidId, ...live },
      data: { deleted_at: now, deleted_by: byInt },
    }),
    db.kid_medication_logs.updateMany({
      where: { kid_id: kidId, ...live },
      data: { deleted_at: now, deleted_by: byInt },
    }),
    db.kid_physicians.updateMany({
      where: { kid_id: kidId, ...live },
      data: { deleted_at: now, deleted_by: byInt },
    }),
    db.kids_assessments.updateMany({
      where: { kid_id: big, ...live },
      data: { deleted_at: now },
    }),
    db.kids_assesments_trials.updateMany({
      where: { kid_id: big, ...live },
      data: { deleted_at: now },
    }),
    db.track_seizures.updateMany({
      where: { kid_id: big, ...live },
      data: { deleted_at: now },
    }),
    db.notifications.updateMany({
      where: { student_id: big, ...live },
      data: { deleted_at: now, deleted_by: byBig },
    }),

    db.kid_task.updateMany({
      where: { kid_id: kidId, ...live },
      data: { deleted_at: now },
    }),
    db.post_comments.updateMany({
      where: { kid_id: kidId, ...live },
      data: { deleted_at: now },
    }),
    db.kid_parents.updateMany({
      where: { kid_id: big, ...live },
      data: { deleted_at: now },
    }),

    // Not records: work waiting to happen, addressed to a child who has gone.
    db.notification_queue.deleteMany({ where: { student_id: big } }),
    db.failed_notifications.deleteMany({ where: { student_id: kidId } }),
  ]);

  if (kidUserId == null) return;

  const userBig = BigInt(kidUserId);
  await db.$transaction([
    db.documents.updateMany({
      where: { user_id: kidUserId, ...live },
      data: { deleted_at: now },
    }),
    db.notes.updateMany({
      where: { note_attendee_user_id: userBig, ...live },
      data: { deleted_at: now },
    }),
    db.messages.updateMany({
      where: {
        OR: [{ sender_id: userBig }, { receiver_id: userBig }],
        ...live,
      },
      data: { deleted_at: now },
    }),
    // The child's own account, so nothing can sign in as them again.
    db.user_fcm_tokens.deleteMany({ where: { user_id: kidUserId } }),
    db.users.updateMany({
      where: { id: userBig, ...live },
      data: { deleted_at: now, deleted_by: byInt, fcm_token: null },
    }),
  ]);
}

/**
 * Closes a parent's account once their last child is gone.
 *
 * A parent exists in this system only as somebody's parent, so an account with
 * no child left on file is an account that can still sign in and see nothing.
 * The legacy controller does the same, matched by email; this matches by the
 * links themselves, which is the same rule without the guesswork.
 */
export async function deactivateOrphanParents(
  parentUserIds: number[],
  actorId: number | null,
): Promise<number[]> {
  const closed: number[] = [];
  for (const parentUserId of parentUserIds) {
    const [guardianRows, linkRows] = await Promise.all([
      db.kid_second_parents.findMany({
        where: { user_id: BigInt(parentUserId), deleted_at: null },
        select: { kid_id: true },
      }),
      db.kid_parents.findMany({
        where: { parent_user_id: BigInt(parentUserId), deleted_at: null },
        select: { kid_id: true },
      }),
    ]);
    const kidIds = [
      ...new Set([
        ...guardianRows.flatMap((r) => (r.kid_id == null ? [] : [r.kid_id])),
        ...linkRows.map((r) => r.kid_id),
      ]),
    ];
    const stillHasAChild =
      kidIds.length > 0 &&
      (await db.kids.count({
        where: { id: { in: kidIds }, deleted_at: null },
      })) > 0;
    if (stillHasAChild) continue;

    const now = new Date();
    await db.$transaction([
      db.user_fcm_tokens.deleteMany({ where: { user_id: parentUserId } }),
      db.users.updateMany({
        where: {
          id: BigInt(parentUserId),
          role: ROLE.PARENT,
          deleted_at: null,
        },
        data: { deleted_at: now, deleted_by: actorId, fcm_token: null },
      }),
    ]);
    closed.push(parentUserId);
  }
  return closed;
}
