import "server-only";

import { ROLE } from "@/config/constants";
import { db } from "@/server/db";
import { attendsOn } from "@/features/students/lib/attend-days";
import type { Prisma } from "@/generated/prisma/client";

/**
 * Data access for the school dashboard (CLAUDE.md §9a + legacy `DashboardController@index`).
 * Aggregates already-migrated modules: students, staff, today's attendance, a weekly attendance
 * series, today's sign-ins, and the pending approval queue (notes + media).
 *
 * Most kid-based metrics accept an optional `kidScope` (kids.id list): when the viewer is a plain
 * TEACHER the dashboard passes the teacher's room-assigned kids (legacy `DashboardController`
 * teacher branch), so Total Students / Parents / Media / Today Attendance match the legacy scoped
 * counts. School Admin / Admin pass `undefined` (no scope ⇒ whole school).
 */
import { dateAt } from "./attendance.repository";

/** BigInt kid-id filter (kids.id, attendances.kid_id), or `undefined` (whole school). */
function kidIdFilter(kidScope?: number[]) {
  return kidScope ? { in: kidScope.map((n) => BigInt(n)) } : undefined;
}

/** Int kid-id filter (posts.kid_id is an Int column), or `undefined` (whole school). */
function kidIdFilterInt(kidScope?: number[]) {
  return kidScope ? { in: kidScope } : undefined;
}

/**
 * Kid ids (kids.id) assigned to a TEACHER's rooms — legacy `DashboardController` teacher scope
 * (`RoomTeachers.user_id = teachers.id` → `room_kids`). A teacher with no `teachers` record or no
 * rooms resolves to an empty scope (⇒ zero counts), mirroring the legacy `if ($teacher)` guard.
 */
export async function teacherRoomKidIds(userId: number): Promise<number[]> {
  const teacher = await db.teachers.findFirst({
    where: { user_id: userId, deleted_at: null },
    select: { id: true },
  });
  if (!teacher) return [];
  const roomLinks = await db.room_teachers.findMany({
    where: { user_id: teacher.id, deleted_at: null },
    select: { room_id: true },
  });
  const roomIds = [
    ...new Set(roomLinks.map((r) => Number(r.room_id)).filter(Boolean)),
  ];
  if (roomIds.length === 0) return [];
  const kidLinks = await db.room_kids.findMany({
    where: { room_id: { in: roomIds.map((r) => BigInt(r)) }, deleted_at: null },
    select: { user_id: true },
  });
  return [...new Set(kidLinks.map((k) => Number(k.user_id)).filter(Boolean))];
}

/** Total active students (status = 1, non-deleted), optionally scoped to a teacher's kids. */
export function activeStudentCount(kidScope?: number[]) {
  return db.kids.count({
    where: { status: 1, deleted_at: null, id: kidIdFilter(kidScope) },
  });
}

/**
 * Active students due in on `day` — those whose attending days include it.
 *
 * A child who comes four days a week is not expected on the fifth, so they are
 * left out of the day's register instead of reading as one who did not come.
 */
export async function scheduledStudentCount(day: string, kidScope?: number[]) {
  const kids = await db.kids.findMany({
    where: { status: 1, deleted_at: null, id: kidIdFilter(kidScope) },
    select: { attend_days: true },
  });
  return kids.filter((k) => attendsOn(k.attend_days, day)).length;
}

/** Active staff (teachers) — always school-wide (legacy `Teacher::count()`). */
export function activeStaffCount() {
  return db.teachers.count({ where: { deleted_at: null } });
}

/** Active parents (guardians), optionally scoped to a teacher's kids. Matches the Parents page. */
export async function activeParentCount(kidScope?: number[]) {
  return db.kid_second_parents.count({
    where: {
      deleted_at: null,
      ...(kidScope ? { kid_id: { in: kidScope.map((n) => BigInt(n)) } } : {}),
    },
  });
}

export interface TodayAttendance {
  present: number;
  late: number;
  half: number;
  /**
   * Students marked absent today (status 0) — by the office or the nightly job.
   *
   * It used to be every student without a row, which counted a child simply
   * not dropped off yet as absent all morning.
   */
  absent: number;
  marked: number;
}

/** Today's student attendance summary (type 2), optionally scoped to a teacher's kids. */
export async function attendanceToday(
  date: string,
  kidScope?: number[],
): Promise<TodayAttendance> {
  const rows = await db.attendances.findMany({
    where: {
      date: dateAt(date),
      type: 2,
      deleted_at: null,
      kid_id: kidIdFilter(kidScope),
    },
    select: { kid_id: true, status: true },
  });
  const byKid = new Map<number, number | null>();
  for (const r of rows) {
    if (r.kid_id == null) continue;
    byKid.set(Number(r.kid_id), r.status ?? null);
  }
  let present = 0;
  let late = 0;
  let half = 0;
  let absent = 0;
  for (const status of byKid.values()) {
    if (status === 1) present += 1;
    else if (status === 3) late += 1;
    else if (status === 2) half += 1;
    else if (status === 0) absent += 1;
  }
  const marked = byKid.size;
  return {
    present,
    late,
    half,
    marked,
    absent,
  };
}

export interface DailyPoint {
  date: string;
  present: number;
  /** Marked absent that day, and not also present on another row. */
  absent: number;
}

/** Distinct present and marked-absent student counts for each given day (oldest → newest). */
export async function dailyAttendance(
  days: string[],
  kidScope?: number[],
): Promise<DailyPoint[]> {
  if (days.length === 0) return [];
  const first = days[0]!;
  const last = days[days.length - 1]!;
  const rows = await db.attendances.findMany({
    where: {
      date: { gte: dateAt(first), lte: dateAt(last) },
      type: 2,
      status: { in: [0, 1] },
      deleted_at: null,
      kid_id: kidIdFilter(kidScope),
    },
    select: { kid_id: true, date: true, status: true },
  });
  // distinct present / absent kids per day
  const presentByDay = new Map<string, Set<number>>();
  const absentByDay = new Map<string, Set<number>>();
  for (const r of rows) {
    /* A `0000-00-00` in the column arrives as an Invalid Date, and asking one
       for its ISO string throws. A day nobody can read is a day to skip. */
    if (!r.date || r.kid_id == null || Number.isNaN(r.date.getTime())) continue;
    const key = r.date.toISOString().slice(0, 10);
    const perDay = r.status === 1 ? presentByDay : absentByDay;
    if (!perDay.has(key)) perDay.set(key, new Set());
    perDay.get(key)!.add(Number(r.kid_id));
  }
  return days.map((d) => {
    const present = presentByDay.get(d) ?? new Set<number>();
    // A child with a present row that day was there, whatever else was filed.
    const absent = [...(absentByDay.get(d) ?? [])].filter(
      (kid) => !present.has(kid),
    ).length;
    return { date: d, present: present.size, absent };
  });
}

export interface SignInRow {
  kid_id: number;
  name: string | null;
  image: string | null;
  status: number;
  intime: string | null;
  outtime: string | null;
}

/** Today's student sign-ins (attendance rows), most recent first, optionally teacher-scoped. */
export async function todaySignIns(
  date: string,
  limit = 12,
  kidScope?: number[],
): Promise<SignInRow[]> {
  const rows = await db.attendances.findMany({
    where: {
      date: dateAt(date),
      type: 2,
      deleted_at: null,
      kid_id: kidIdFilter(kidScope),
    },
    orderBy: { id: "desc" },
    take: limit,
    select: {
      kid_id: true,
      status: true,
      intime: true,
      outtime: true,
    },
  });
  const kidIds = rows
    .map((r) => Number(r.kid_id))
    .filter((n) => Number.isFinite(n) && n > 0);
  const kids = await db.kids.findMany({
    where: { id: { in: kidIds.map((n) => BigInt(n)) } },
    select: { id: true, name: true, image: true },
  });
  const byId = new Map(kids.map((k) => [Number(k.id), k]));
  return rows.map((r) => {
    const k = byId.get(Number(r.kid_id));
    return {
      kid_id: Number(r.kid_id),
      name: k?.name ?? null,
      image: k?.image ?? null,
      status: r.status ?? 0,
      intime: r.intime ?? null,
      outtime: r.outtime ?? null,
    };
  });
}

/**
 * Total media posts — counts every non-deleted post (any status), matching the per-student
 * "Total Media" tally on the Media page (`postCountsByKid`) so the dashboard card reconciles
 * with that list. Optionally scoped to a teacher's kids.
 */
export function totalMediaCount(kidScope?: number[]) {
  return db.posts.count({
    where: { deleted_at: null, kid_id: kidIdFilterInt(kidScope) },
  });
}

/**
 * Notes — legacy `$totalNote`. School Admin / Admin (no scope) count all notes; a plain TEACHER
 * (kidScope passed) counts only notes addressed to their room kids: legacy
 * `Note::whereIn('note_attendee_user_id', $user_ids)` where `$user_ids` are the `kids.user_id`
 * (linked user accounts) of the teacher's room kids. `note_attendee_user_id` is BigInt while
 * `kids.user_id` is a VarChar holding the numeric user id, so map string → BigInt.
 */
export async function totalNotesCount(kidScope?: number[]) {
  if (!kidScope) return db.notes.count({ where: { deleted_at: null } });
  if (kidScope.length === 0) return 0;
  const kids = await db.kids.findMany({
    where: { id: { in: kidScope.map((n) => BigInt(n)) } },
    select: { user_id: true },
  });
  const attendeeUserIds = kids
    .map((k) => k.user_id)
    .filter((v): v is string => v != null && /^\d+$/.test(v))
    .map((v) => BigInt(v));
  if (attendeeUserIds.length === 0) return 0;
  return db.notes.count({
    where: { deleted_at: null, note_attendee_user_id: { in: attendeeUserIds } },
  });
}

/**
 * Incidents — legacy `$totalIncidents`. School Admin / Admin (no scope) count all incidents; a
 * plain TEACHER (kidScope passed) counts only approved (status 1) incidents involving their room
 * kids — legacy teacher branch `Incident::where('status', 1)->whereHas('students', student_id ∈
 * teacher-room kids)`. Kids link via the `incident_students` pivot (`student_id` = kids.id).
 */
export async function totalIncidentsCount(kidScope?: number[]) {
  if (!kidScope) return db.incidents.count({ where: { deleted_at: null } });
  if (kidScope.length === 0) return 0;
  const pivots = await db.incident_students.findMany({
    where: {
      deleted_at: null,
      student_id: { in: kidScope.map((n) => BigInt(n)) },
    },
    select: { incident_id: true },
  });
  const incidentIds = [...new Set(pivots.map((p) => p.incident_id))];
  if (incidentIds.length === 0) return 0;
  return db.incidents.count({
    where: { deleted_at: null, status: 1, id: { in: incidentIds } },
  });
}

/** Skill/"Type" library size — legacy `$totalSkills`. */
export function totalSkillsCount() {
  return db.skills.count({ where: { deleted_at: null } });
}

/** Total goals — every non-deleted task (matches the `/goals` list the card links to). */
export function totalGoalsCount() {
  return db.tasks.count({ where: { deleted_at: null } });
}

/**
 * Pending goals — tasks with no assigned kid (legacy `Task::has('kids', 0)`). The `kid_task`
 * pivot has no introspected relation, so resolve the assigned task ids first.
 */
export async function goalPendingCount() {
  const assigned = await db.kid_task.findMany({
    where: { deleted_at: null },
    select: { task_id: true },
    distinct: ["task_id"],
  });
  const assignedIds = assigned.map((t) => BigInt(t.task_id));
  return db.tasks.count({
    where: { deleted_at: null, id: { notIn: assignedIds } },
  });
}

/** Counts for the approval queue. */
export function pendingNotesCount() {
  return db.notes.count({ where: { status: null, deleted_at: null } });
}
export function pendingMediaCount() {
  return db.posts.count({ where: { status: null, deleted_at: null } });
}
export function pendingProfileRequestCount() {
  return db.profile_update_requests
    .count({ where: { status: 0 } })
    .catch(() => 0);
}

export interface PendingApprovalRow {
  id: number;
  type: "note" | "media";
  title: string | null;
  description: string | null;
  student: string | null;
  by: string | null;
  /** First media filename/url for media posts (preview thumbnail). */
  media_name: string | null;
  media_url: string | null;
  /** Note attachment filename, if any. */
  file_name: string | null;
  created_at: Date | null;
}

/**
 * Recent pending notes + media for the approval widget (newest first).
 *
 * The office sees the school's queue. A teacher sees only what they sent, about
 * children still in their rooms: this read the whole school's queue for
 * everybody, so a teacher's dashboard showed other rooms' children's pending
 * photographs and notes.
 */
export async function recentPendingApprovals(
  limit = 8,
  teacher?: { userId: number; kidIds: number[] },
): Promise<PendingApprovalRow[]> {
  const attendees = teacher
    ? (
        await db.kids.findMany({
          where: { id: { in: teacher.kidIds.map((n) => BigInt(n)) } },
          select: { user_id: true },
        })
      )
        .map((k) => Number(k.user_id))
        .filter((n) => Number.isFinite(n) && n > 0)
    : [];
  const [notes, posts] = await Promise.all([
    db.notes.findMany({
      where: {
        status: null,
        deleted_at: null,
        ...(teacher
          ? {
              note_created_user_id: teacher.userId,
              note_attendee_user_id: { in: attendees },
            }
          : {}),
      },
      orderBy: { id: "desc" },
      take: limit,
      select: {
        id: true,
        title: true,
        description: true,
        file_name: true,
        note_created_user_id: true,
        note_attendee_user_id: true,
        created_at: true,
      },
    }),
    db.posts.findMany({
      where: {
        status: null,
        deleted_at: null,
        ...(teacher
          ? {
              upload_by: teacher.userId,
              OR: [{ kid_id: { in: teacher.kidIds } }, { kid_id: null }],
            }
          : {}),
      },
      orderBy: { id: "desc" },
      take: limit,
      select: {
        id: true,
        description: true,
        kid_id: true,
        upload_by: true,
        created_at: true,
      },
    }),
  ]);

  // First media per pending post (preview thumbnail).
  const postIds = posts.map((p) => p.id);
  const medias = postIds.length
    ? await db.post_medias.findMany({
        where: { post_id: { in: postIds } },
        orderBy: { id: "asc" },
        select: { post_id: true, media_name: true, media_url: true },
      })
    : [];
  const firstMedia = new Map<
    number,
    { media_name: string | null; media_url: string | null }
  >();
  for (const m of medias) {
    const pid = Number(m.post_id);
    if (!firstMedia.has(pid)) {
      firstMedia.set(pid, {
        media_name: m.media_name,
        media_url: m.media_url,
      });
    }
  }

  // Resolve creator names + student names.
  const creatorIds = [
    ...notes.map((n) => Number(n.note_created_user_id)),
    ...posts.map((p) => Number(p.upload_by)),
  ].filter((n) => Number.isFinite(n) && n > 0);
  const attendeeUserIds = notes
    .map((n) => Number(n.note_attendee_user_id))
    .filter((n) => Number.isFinite(n) && n > 0);
  const kidIds = posts
    .map((p) => Number(p.kid_id))
    .filter((n) => Number.isFinite(n) && n > 0);

  const [creators, kidsByUser, kidsById] = await Promise.all([
    db.users.findMany({
      where: { id: { in: creatorIds.map((n) => BigInt(n)) } },
      select: { id: true, name: true },
    }),
    db.kids.findMany({
      where: { user_id: { in: attendeeUserIds.map(String) } },
      select: { user_id: true, name: true, guardian_name: true },
    }),
    db.kids.findMany({
      where: { id: { in: kidIds.map((n) => BigInt(n)) } },
      select: { id: true, name: true },
    }),
  ]);
  const creatorName = new Map(creators.map((u) => [Number(u.id), u.name]));
  const kidByUser = new Map(
    kidsByUser.map((k) => [String(k.user_id), k.name ?? k.guardian_name]),
  );
  const kidById = new Map(kidsById.map((k) => [Number(k.id), k.name]));

  const noteRows: PendingApprovalRow[] = notes.map((n) => ({
    id: Number(n.id),
    type: "note",
    title: n.title ?? n.description ?? "Note",
    description: n.description ?? null,
    student: kidByUser.get(String(n.note_attendee_user_id)) ?? null,
    by: creatorName.get(Number(n.note_created_user_id)) ?? null,
    media_name: null,
    media_url: null,
    file_name: n.file_name ?? null,
    created_at: n.created_at ?? null,
  }));
  const mediaRows: PendingApprovalRow[] = posts.map((p) => {
    const media = firstMedia.get(Number(p.id));
    return {
      id: Number(p.id),
      type: "media",
      title: p.description ?? "Media post",
      description: p.description ?? null,
      student: kidById.get(Number(p.kid_id)) ?? null,
      by: creatorName.get(Number(p.upload_by)) ?? null,
      media_name: media?.media_name ?? null,
      media_url: media?.media_url ?? null,
      file_name: null,
      created_at: p.created_at ?? null,
    };
  });

  // Balance the queue so notes aren't starved by the (usually more numerous and newer)
  // media: alternate newest-note / newest-media until the limit is filled, then order the
  // chosen rows by recency for display. A pure recency merge would let a burst of media
  // push every note out of the visible window.
  const byDate = (a: PendingApprovalRow, b: PendingApprovalRow) =>
    (b.created_at?.getTime() ?? 0) - (a.created_at?.getTime() ?? 0);
  const notesSorted = [...noteRows].sort(byDate);
  const mediaSorted = [...mediaRows].sort(byDate);

  const balanced: PendingApprovalRow[] = [];
  let ni = 0;
  let mi = 0;
  while (
    balanced.length < limit &&
    (ni < notesSorted.length || mi < mediaSorted.length)
  ) {
    const note = notesSorted[ni];
    if (note) {
      balanced.push(note);
      ni++;
    }
    const media = mediaSorted[mi];
    if (balanced.length < limit && media) {
      balanced.push(media);
      mi++;
    }
  }
  return balanced.sort(byDate);
}

export interface QueryIncidentRow {
  id: bigint;
  nature_of_injury: string;
  incident_date: Date | null;
  incident_time: Date | null;
  status: number | null;
  student_names: string[];
}

export async function recentIncidents(
  limit: number,
  isTeacher: boolean,
  kidScope?: number[],
  writerUserId?: number,
): Promise<QueryIncidentRow[]> {
  /*
   * The panel is a to-do list, not an archive.
   *
   * The office is shown what is still waiting on them — an approved report has
   * been dealt with and only pushes the unfinished ones off the bottom of a
   * five-row list.
   *
   * Everybody sees the same thing: reports still waiting. A teacher's are the
   * ones in their rooms or written by them — they cannot approve any of it, but
   * knowing a report has not gone through is what stops the same incident being
   * filed twice.
   */
  const where: Prisma.incidentsWhereInput = { deleted_at: null, status: 0 };

  if (kidScope !== undefined) {
    if (kidScope.length === 0 && !writerUserId) return [];
    const pivots = await db.incident_students.findMany({
      where: {
        deleted_at: null,
        student_id: { in: kidScope.map((s) => BigInt(s)) },
      },
      select: { incident_id: true },
    });
    const incidentIds = [...new Set(pivots.map((p) => p.incident_id))];

    if (isTeacher) {
      /*
       * A teacher's pending reports: in their rooms, or written by them.
       *
       * They used to be shown approved ones too, which made this a mixed
       * archive rather than the to-do list every other card on the panel is.
       * The whole panel is now one question — what is still waiting — and the
       * answer for a report they cannot approve is that the office has not yet.
       */
      const mine = writerUserId ? { created_by: BigInt(writerUserId) } : null;
      const inRooms =
        incidentIds.length > 0 ? { id: { in: incidentIds } } : null;
      const options = [inRooms, mine].filter(
        Boolean,
      ) as Prisma.incidentsWhereInput[];
      if (options.length === 0) return [];
      where.OR = options;
    } else {
      if (incidentIds.length === 0) return [];
      where.id = { in: incidentIds };
    }
  }

  const rows = await db.incidents.findMany({
    where,
    orderBy: [{ incident_date: "desc" }, { id: "desc" }],
    take: limit,
  });

  if (rows.length === 0) return [];

  const incidentIds = rows.map((r) => r.id);
  const pivots = await db.incident_students.findMany({
    where: {
      incident_id: { in: incidentIds },
      deleted_at: null,
    },
    select: { incident_id: true, student_id: true },
  });

  const studentIds = pivots.map((p) => p.student_id);
  const kids = await db.kids.findMany({
    where: { id: { in: studentIds } },
    select: { id: true, name: true },
  });
  const kidsMap = new Map(kids.map((k) => [k.id.toString(), k.name ?? ""]));

  const studentNamesMap = new Map<string, string[]>();
  for (const pivot of pivots) {
    const name = kidsMap.get(pivot.student_id.toString());
    if (name) {
      const list = studentNamesMap.get(pivot.incident_id.toString()) ?? [];
      list.push(name);
      studentNamesMap.set(pivot.incident_id.toString(), list);
    }
  }

  return rows.map((r) => ({
    id: r.id,
    nature_of_injury: r.nature_of_injury,
    incident_date: r.incident_date,
    incident_time: r.incident_time,
    status: r.status,
    student_names: studentNamesMap.get(r.id.toString()) ?? [],
  }));
}

export async function upcomingEvents(limit: number, todayStr: string) {
  const todayDate = new Date(`${todayStr}T00:00:00`);

  return db.app_events.findMany({
    where: {
      deleted_at: null,
      date: { gte: todayDate },
    },
    orderBy: [{ date: "asc" }, { from_time: "asc" }],
    take: limit,
  });
}
