import "server-only";

/**
 * Attendance business logic — student + teacher check-in/out, mark-absent, and the
 * student/monthly/absent/teacher lists that back both the portal DataTables and the
 * `/api/attendance` endpoints. Reproduces the legacy `AttendancesController` (CLAUDE.md §4):
 * whole-school monthly aggregation (every day in range), `updateOrCreate` drop/pick semantics, and
 * the `status` (0–3) / `type` (1 teacher, 2 student) model. Attendance rows are **hard-deleted**.
 */
import { eachDayOfInterval, format } from "date-fns";

import { ATTENDANCE_STATUS, ATTENDANCE_TYPE, ROLE } from "@/config/constants";
import { formatDate, uploadUrl } from "@/lib/format";
import { dateOnly } from "@/lib/serialize";
import {
  formatClock,
  formatTimeOfDay,
  minutesBetween,
  parseDateTime,
  parseTimeOfDay,
  parseTimeToMinutes,
} from "@/lib/time";
import { logActivity } from "@/server/audit";
import { auditDiff } from "@/server/audit/diff";
import { ApiError } from "@/server/http";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as repo from "@/server/repositories/attendance.repository";
import * as dashboardRepo from "@/server/repositories/dashboard.repository";
import * as questionsRepo from "@/server/repositories/questionnaires.repository";
import * as recipients from "@/server/repositories/recipients.repository";
import * as studentsRepo from "@/server/repositories/students.repository";
import { saveUpload, type Uploadable } from "@/server/storage";
import {
  SCREEN,
  screenData,
} from "@/features/notifications/lib/notification-screens";
import { notify } from "@/features/notifications/services/notifications.service";
import {
  attendsOn,
  isoWeekday,
  SCHOOL_WEEKDAYS,
} from "@/features/students/lib/attend-days";
import type { AuthUser } from "@/types";

import type {
  AbsentAttendanceQuery,
  MarkAbsentInput,
  MarkStudentInput,
  MarkTeacherInput,
  MonthlyAttendanceQuery,
  PresentAttendanceQuery,
  StudentAttendanceQuery,
  TeacherAttendanceQuery,
} from "../schemas";
import type {
  AbsentAttendanceItem,
  MonthlyAttendanceItem,
  PresentAttendanceItem,
  StudentAttendanceItem,
  TeacherAttendanceItem,
} from "../types";

/** Combine a `yyyy-MM-dd` date with a `"h:mm A"`/`"HH:mm"` time → stored datetime string. */
function combine(date: string, time: string | null | undefined): string | null {
  const mins = parseTimeToMinutes(time);
  if (mins === null) return null;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date} ${p(Math.floor(mins / 60))}:${p(mins % 60)}:00`;
}

/**
 * Guard: a check-out time must not precede the check-in time. Throws a 422 when it does,
 * so we never store an out-before-in session (which `minutesBetween` would otherwise clamp
 * to a bogus `totaltime` of 0). Both args are stored datetime strings; the check is skipped
 * when either side is missing.
 */
function assertOutNotBeforeIn(
  intime: string | null | undefined,
  outtime: string | null | undefined,
): void {
  const start = parseDateTime(intime);
  const end = parseDateTime(outtime);
  if (start && end && end.getTime() < start.getTime()) {
    throw new ApiError(
      "Check-out time cannot be before the check-in time.",
      422,
    );
  }
}

function formatAttendanceSignUrl(
  signUrl: string | null | undefined,
  fileName: string | null | undefined,
): string | null {
  if (!fileName) return null;
  if (fileName.startsWith("http") || fileName.startsWith("/")) return fileName;

  /*
   * A stored name that is already a path is the whole answer.
   *
   * Legacy rows keep the folder in `sign_url` and only the file's name in
   * `in_file_name`, so the two are joined. A file uploaded straight to S3 is
   * written as its full key, and joining it to the folder produced
   * `attendance/<date>/storage/attendance/<date>/x.png` — a 404 with a
   * signature sitting perfectly well in the bucket.
   */
  if (fileName.includes("/")) return uploadUrl(fileName);

  if (signUrl) {
    const folder = signUrl.replace(/\/+$/, "");
    return uploadUrl(`${folder}/${fileName}`);
  }
  return uploadUrl(`storage/attendance/${fileName}`);
}

/* ----------------------------------- lists ----------------------------------- */

export async function listStudentAttendance(
  query: StudentAttendanceQuery,
  restrictKidIds?: number[],
): Promise<PageResult<StudentAttendanceItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  // Legacy Daily tab lists all students except those already marked absent for the date
  // (absent students live on the Absent tab).
  const absentRows = await repo.absentStudentsOnDate(query.date);
  const excludeKidIds = absentRows.map((r) => Number(r.kid_id)).filter(Boolean);
  const { rows, total } = await repo.listKidsForAttendance(
    { search: query.search, restrictKidIds, excludeKidIds },
    page,
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );
  const att = await repo.studentAttendanceOnDate(
    rows.map((r) => Number(r.id)),
    query.date,
  );
  /* Which room each child belongs to — the office reads the whole school here
     and a name on its own does not say whose register this is. */
  const rooms = await studentsRepo.roomMapForKids(
    rows.map((r) => Number(r.id)),
  );
  const items: StudentAttendanceItem[] = rows.map((kid) => {
    const a = att.get(Number(kid.id));
    return {
      kid_id: Number(kid.id),
      name: kid.name,
      image_url: uploadUrl(kid.image),
      room: rooms.get(Number(kid.id))?.full?.name ?? null,
      attendance_id: a ? Number(a.id) : null,
      date: a ? dateOnly(a.date) : null,
      droped_by_name: a?.droped_by_name ?? null,
      picked_by_name: a?.picked_by_name ?? null,
      in_sign_url: formatAttendanceSignUrl(a?.sign_url, a?.in_file_name),
      intime: formatClock(a?.intime),
      out_sign_url: formatAttendanceSignUrl(a?.sign_url, a?.out_file_name),
      outtime: formatClock(a?.outtime),
      status: a?.status ?? null,
      /* Absent only when somebody marked it — a child with nothing written
         down is not here yet, whatever the hour. */
      absent: a?.status === ATTENDANCE_STATUS.ABSENT && !a?.intime,
      /* Whether the child is due in on this date — a four-day student is not
         on Friday's register, and is never marked absent from it. */
      scheduled: attendsOn(kid.attend_days, query.date),
    };
  });
  return pageResult(items, total, page);
}

export async function listMonthlyAttendance(
  query: MonthlyAttendanceQuery,
  restrictKidIds?: number[],
): Promise<PageResult<MonthlyAttendanceItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const kids = await repo.allKidsForAttendance({
    search: query.search,
    restrictKidIds,
  });
  const kidIds = kids.map((k) => Number(k.id));
  const [records, rooms] = await Promise.all([
    repo.studentAttendanceRange(kidIds, query.from, query.to),
    repo.roomNamesForKids(kidIds),
  ]);

  /**
   * A day counted once, however many times the child came and went.
   *
   * One day can hold several sessions — a child collected at lunchtime and
   * brought back, or a drop-off pressed twice — and these were counted a row at
   * a time, so "days attended" read 4 for a child who came on 3 days. The
   * calendar and this list are the same month, and a school reading both was
   * being told two different numbers.
   *
   * The hours still add every session up: that is time in the building, and two
   * halves of a day really are two spells of it.
   */
  interface Agg {
    present: Set<string>;
    absent: Set<string>;
    minutes: number;
    noSignOut: number;
  }
  const agg = new Map<number, Agg>();
  for (const r of records) {
    if (r.kid_id == null || !r.date) continue;
    // Legacy `monthlyindex` counts every day in the range (no weekend exclusion).
    const id = Number(r.kid_id);
    const a = agg.get(id) ?? {
      present: new Set<string>(),
      absent: new Set<string>(),
      minutes: 0,
      noSignOut: 0,
    };
    const day = dateOnly(r.date) ?? "";
    if (r.status === 1) a.present.add(day);
    if (r.status === 0) a.absent.add(day);
    if (r.status === 1 && !r.outtime) a.noSignOut += 1;
    a.minutes += minutesBetween(r.intime, r.outtime);
    agg.set(id, a);
  }

  const all: MonthlyAttendanceItem[] = kids.map((kid) => {
    const a = agg.get(Number(kid.id));
    const minutes = a?.minutes ?? 0;
    const days = a?.present.size ?? 0;
    return {
      kid_id: Number(kid.id),
      name: kid.name,
      room: rooms.get(Number(kid.id)) ?? null,
      days_attended: days,
      /* A day the school wrote down as absent, counted once — and never
         counted as absent if the child also turned up that day, or if it was
         not one of the days they attend. */
      absent_days: a
        ? [...a.absent].filter(
            (day) => !a.present.has(day) && attendsOn(kid.attend_days, day),
          ).length
        : 0,
      // Legacy: "0 Hr" when nothing logged, else "{h} Hrs {m} Mins".
      hours_attended:
        minutes === 0
          ? "0 Hr"
          : `${Math.floor(minutes / 60)} Hrs ${minutes % 60} Mins`,
      // Legacy: "N/A" when the student has no attendance this range, else the no-sign-out count.
      no_sign_out:
        days === 0 && minutes === 0 ? "N/A" : String(a?.noSignOut ?? 0),
    };
  });
  // Legacy list order (per the DataTable render): by student's last name, ascending.
  all.sort((x, y) => lastName(x.name).localeCompare(lastName(y.name)));

  const start = (query.page - 1) * query.pageSize;
  return pageResult(all.slice(start, start + query.pageSize), all.length, page);
}

/** Last word of a name (the surname the legacy Monthly list is ordered by); "" when unnamed. */
function lastName(name: string | null): string {
  const parts = (name ?? "").trim().split(/\s+/);
  return parts[parts.length - 1] ?? "";
}

export async function listPresentAttendance(
  query: PresentAttendanceQuery,
  restrictKidIds?: number[],
): Promise<PageResult<PresentAttendanceItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  // Scope to a teacher's students when not an admin (undefined = whole school).
  const rows = await repo.presentStudentsOnDate(query.date, restrictKidIds);
  const ids = rows.map((r) => Number(r.kid_id)).filter(Boolean);
  const [rooms, kids] = await Promise.all([
    repo.roomNamesForKids(ids),
    repo.allKidsForAttendance({}),
  ]);
  const kidById = new Map(kids.map((k) => [Number(k.id), k]));

  let filtered = rows;
  if (query.search) {
    const term = query.search.toLowerCase();
    filtered = rows.filter((r) =>
      (kidById.get(Number(r.kid_id))?.name ?? "").toLowerCase().includes(term),
    );
  }

  const all: PresentAttendanceItem[] = filtered.map((r) => {
    const kid = kidById.get(Number(r.kid_id));
    return {
      attendance_id: Number(r.id),
      kid_id: Number(r.kid_id),
      name: kid?.name ?? null,
      image_url: uploadUrl(kid?.image),
      room: rooms.get(Number(r.kid_id)) ?? null,
      intime: formatClock(r.intime),
      outtime: formatClock(r.outtime),
      droped_by_name: r.droped_by_name ?? null,
      picked_by_name: r.picked_by_name ?? null,
      status: r.status ?? null,
    };
  });
  const start = (query.page - 1) * query.pageSize;
  return pageResult(all.slice(start, start + query.pageSize), all.length, page);
}

/**
 * The Absent list: the children a member of staff marked absent for the day.
 *
 * Nothing is counted absent on its own. The school asked for this after an
 * emergency closure: a list that filled itself with every child who had no
 * drop-off would have told every family their child was missing on a day the
 * school was shut. A child with nothing written down is simply not marked.
 */
export async function listAbsentAttendance(
  query: AbsentAttendanceQuery,
  restrictKidIds?: number[],
): Promise<PageResult<AbsentAttendanceItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const rows = await repo.absentStudentsOnDate(query.date, restrictKidIds);
  if (rows.length === 0) return pageResult([], 0, page);

  const kidIds = rows.map((r) => Number(r.kid_id)).filter(Boolean);
  const [kids, rooms] = await Promise.all([
    repo.allKidsForAttendance({}),
    repo.roomNamesForKids(kidIds),
  ]);
  const kidById = new Map(kids.map((k) => [Number(k.id), k]));

  let all: AbsentAttendanceItem[] = rows.map((r) => {
    const kid = kidById.get(Number(r.kid_id));
    return {
      attendance_id: Number(r.id),
      kid_id: Number(r.kid_id),
      name: kid?.name ?? null,
      room: rooms.get(Number(r.kid_id)) ?? null,
      absent_date: r.absent_date ? dateOnly(r.absent_date) : query.date,
      absent_time: formatTimeOfDay(r.absent_time ?? null),
      absent_note: r.absent_note ?? null,
    };
  });

  // Legacy `name` filter (kids.name LIKE) + list order by student name.
  if (query.search) {
    const term = query.search.toLowerCase();
    all = all.filter((a) => (a.name ?? "").toLowerCase().includes(term));
  }
  all.sort((x, y) => (x.name ?? "").localeCompare(y.name ?? ""));

  const start = (query.page - 1) * query.pageSize;
  return pageResult(all.slice(start, start + query.pageSize), all.length, page);
}

/** The office — the only roles allowed to look at somebody else's attendance. */
function isAdminRole(role: number | null | undefined): boolean {
  return role === ROLE.SCHOOL_ADMIN;
}

/**
 * Which teacher a request may actually read.
 *
 * The office gets what it asked for. Anyone else gets themselves, whatever they
 * asked for — and `-1` when they have no staff record at all, which matches no
 * row rather than every row.
 */
async function scopeTeacherId(
  asked: number | undefined,
  user: AuthUser | undefined,
): Promise<number | undefined> {
  if (!user || isAdminRole(user.role)) return asked;
  const own = await repo.findTeacherByUserId(user.id);
  return own ? Number(own.id) : -1;
}

/**
 * The days a teacher signed in between two dates, and the day they joined —
 * what "My Attendance" is counted from. `null` when the account has no staff
 * record, so there is nothing of their own to count.
 */
export async function ownAttendanceDays(
  user: AuthUser,
  from: string,
  to: string,
): Promise<{
  days: Set<string>;
  joined: string | null;
  workDays: string | null;
} | null> {
  const own = await repo.findTeacherByUserId(user.id);
  if (!own) return null;
  // A month is at most 31 days, and a day holds one row per sign-in.
  const { rows } = await repo.listTeacherAttendance(
    { teacherId: Number(own.id), from, to },
    { page: 1, pageSize: 100 },
  );
  const days = new Set<string>();
  for (const row of rows) {
    const day = dateOnly(row.date);
    if (day) days.add(day);
  }
  return {
    days,
    joined: dateOnly(own.joining_date) ?? null,
    workDays: own.work_days ?? null,
  };
}

export async function listTeacherAttendance(
  query: TeacherAttendanceQuery,
  user?: AuthUser,
): Promise<PageResult<TeacherAttendanceItem>> {
  const page = { page: query.page, pageSize: query.pageSize };

  /*
   * A teacher sees their own days and nobody else's.
   *
   * This is the endpoint behind "My Attendance" and the check-in screen, so it
   * cannot simply be closed to teachers — instead the scope is taken out of
   * their hands: whatever `teacher_id` they ask for, they get their own. The
   * office asks for whoever it likes. `-1` is the "no such teacher" id used
   * elsewhere for the same purpose (payroll), and answers an empty page rather
   * than everybody's.
   */
  const teacherId = await scopeTeacherId(query.teacher_id, user);

  const { rows, total } = await repo.listTeacherAttendance(
    {
      teacherId,
      date: query.date,
      from: query.from,
      to: query.to,
      search: query.search,
    },
    page,
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );
  const names = await repo.teacherNames(
    rows.map((r) => r.teacher_id ?? 0).filter(Boolean),
  );
  const items: TeacherAttendanceItem[] = rows.map((r) => ({
    attendance_id: Number(r.id),
    teacher_id: r.teacher_id,
    name: r.teacher_id ? (names.get(r.teacher_id)?.name ?? null) : null,
    in_sign_url: formatAttendanceSignUrl(r.sign_url, r.in_file_name),
    intime: formatClock(r.intime),
    out_sign_url: formatAttendanceSignUrl(r.sign_url, r.out_file_name),
    outtime: formatClock(r.outtime),
    date: r.date ? formatDate(r.date) : null,
  }));
  return pageResult(items, total, page);
}

/**
 * Staff attendance for a chart — how many people were in on each day.
 *
 * "Absent" is not recorded for staff: a day with no row is a day nobody signed
 * in for. So each day counts the distinct people who did, against the number of
 * staff on the books, and the caller can read the gap as the absence.
 */
export async function teacherAttendanceSummary(query: {
  from: string;
  to: string;
}): Promise<{
  total_staff: number;
  /** Staff due in today — part-timers on their day off left out. */
  scheduled_today: number;
  present_today: number;
  /** `scheduled`: how many were due in that day. */
  daily: { date: string; present: number; scheduled: number }[];
}> {
  const [rows, totalStaff, workDays] = await Promise.all([
    repo.teacherAttendanceInRange(query.from, query.to),
    dashboardRepo.activeStaffCount(),
    repo.activeTeacherWorkDays(),
  ]);
  /* How many on the books work on `day`. */
  const dueOn = (day: string) =>
    workDays.filter((days) => attendsOn(days, day)).length;

  const perDay = new Map<string, Set<number>>();
  for (const row of rows) {
    if (!row.date) continue;
    const day = format(row.date, "yyyy-MM-dd");
    const seen = perDay.get(day) ?? new Set<number>();
    if (row.teacher_id != null) seen.add(Number(row.teacher_id));
    perDay.set(day, seen);
  }

  const daily = eachDayOfInterval({
    start: new Date(`${query.from}T00:00:00`),
    end: new Date(`${query.to}T00:00:00`),
  }).map((d) => {
    const day = format(d, "yyyy-MM-dd");
    return {
      date: day,
      present: perDay.get(day)?.size ?? 0,
      scheduled: dueOn(day),
    };
  });

  // Today is asked for on its own when it falls outside the span — a card
  // showing last month must not report that nobody came in today.
  const today = format(new Date(), "yyyy-MM-dd");
  const presentToday = perDay.has(today)
    ? (perDay.get(today)?.size ?? 0)
    : today >= query.from && today <= query.to
      ? 0
      : new Set(
          (await repo.teacherAttendanceInRange(today, today))
            .map((row) => Number(row.teacher_id))
            .filter((id) => Number.isFinite(id)),
        ).size;

  return {
    total_staff: totalStaff,
    scheduled_today: dueOn(today),
    present_today: presentToday,
    daily,
  };
}

/* ----------------------------------- writes ---------------------------------- */

/**
 * Tells a child's parents that the school signed the child in or out.
 *
 * A parent who drops off at the gate signs for it themselves; when the office or
 * a teacher marks it instead, the parent hears nothing unless told. The legacy
 * dashboard pushed this to every parent of the child, naming who did it and the
 * time recorded, and opened the child's sessions on tap - this does the same.
 */
async function notifyParentsOfMark(
  kidId: number,
  action: "drop" | "pick",
  at: string | null,
  actorId: number | null,
): Promise<void> {
  try {
    const [parentIds, name, actorNames] = await Promise.all([
      recipients.allParentUserIdsForKid(kidId),
      recipients.kidName(kidId),
      recipients.userNamesByIds([actorId]),
    ]);
    if (parentIds.length === 0) return;

    const student = name ?? "Your child";
    const actor = (actorId ? actorNames.get(actorId) : null) ?? "the school";
    const time = formatClock(at);

    const title =
      action === "drop" ? "Student signed in" : "Student signed out";
    const body = `${student} was signed ${
      action === "drop" ? "in" : "out"
    } by ${actor}${time ? ` at ${time}` : ""}.`;

    await notify({
      receiverUserIds: parentIds,
      title,
      body,
      studentId: kidId,
      data: {
        type: "attendance",
        action,
        ...screenData(SCREEN.studentSessions(kidId, name)),
      },
      senderUserId: actorId,
    });
  } catch (err) {
    // A missed notification does not make the attendance wrong - so just log.
    console.error("[attendance] parent notify failed", err);
  }
}

export async function markStudentAttendance(
  input: MarkStudentInput,
  actorId: number | null,
  files?: { checkIn?: Uploadable | null; checkOut?: Uploadable | null },
): Promise<number> {
  const now = new Date();
  const dir = `attendance/${input.date}`;
  const inSign = files?.checkIn
    ? (await saveUpload(files.checkIn, dir)).path
    : undefined;
  const outSign = files?.checkOut
    ? (await saveUpload(files.checkOut, dir)).path
    : undefined;

  const existing = await repo.findStudentAttendance(
    input.student_id,
    input.date,
  );
  const intimeStr = combine(input.date, input.intime);
  const outtimeStr = combine(input.date, input.outtime);

  if (existing && !existing.outtime && (outtimeStr || outSign)) {
    // Pick-up — close the open session. Reject a check-out earlier than the check-in.
    assertOutNotBeforeIn(existing.intime, outtimeStr);
    const total =
      existing.intime && outtimeStr
        ? String(minutesBetween(existing.intime, outtimeStr))
        : existing.totaltime;
    const update = {
      outtime: outtimeStr ?? existing.outtime,
      out_file_name: outSign ?? existing.out_file_name,
      sign_url: dir,
      picked_by_name: input.picked_by_name ?? existing.picked_by_name,
      totaltime: total,
      status: input.status,
      updated_by: actorId ? BigInt(actorId) : null,
      updated_at: now,
    };
    await repo.updateAttendance(Number(existing.id), update);
    await logActivity({
      actorId,
      model: "Attendance",
      modelId: Number(existing.id),
      action: "updated",
      changes: {
        fields: auditDiff(
          existing as unknown as Record<string, unknown>,
          update as Record<string, unknown>,
        ),
      },
    });
    if (update.outtime) {
      void notifyParentsOfMark(
        input.student_id,
        "pick",
        update.outtime,
        actorId,
      );
    }
    return Number(existing.id);
  }

  if (existing) {
    // Editing the check-in on a record that already has a check-out: keep in ≤ out.
    assertOutNotBeforeIn(intimeStr ?? existing.intime, existing.outtime);
    const update = {
      status: input.status,
      intime: intimeStr ?? existing.intime,
      in_file_name: inSign ?? existing.in_file_name,
      droped_by_name: input.droped_by_name ?? existing.droped_by_name,
      updated_by: actorId ? BigInt(actorId) : null,
      updated_at: now,
    };
    await repo.updateAttendance(Number(existing.id), update);
    await logActivity({
      actorId,
      model: "Attendance",
      modelId: Number(existing.id),
      action: "updated",
      changes: {
        fields: auditDiff(
          existing as unknown as Record<string, unknown>,
          update as Record<string, unknown>,
        ),
      },
    });
    // Only a first sign-in is news to the parent; moving a time is a correction.
    if (!existing.intime && intimeStr) {
      void notifyParentsOfMark(input.student_id, "drop", intimeStr, actorId);
    }
    return Number(existing.id);
  }

  // New record supplying both times at once — reject out-before-in.
  assertOutNotBeforeIn(intimeStr, outtimeStr);
  const id = await repo.createAttendance({
    kid_id: BigInt(input.student_id),
    date: repo.dateAt(input.date),
    type: ATTENDANCE_TYPE.STUDENT,
    status: input.status,
    intime: intimeStr,
    outtime: outtimeStr,
    in_file_name: inSign,
    out_file_name: outSign,
    sign_url: inSign || outSign ? dir : undefined,
    droped_by_name: input.droped_by_name ?? undefined,
    picked_by_name: input.picked_by_name ?? undefined,
    totaltime:
      intimeStr && outtimeStr
        ? String(minutesBetween(intimeStr, outtimeStr))
        : undefined,
    created_by: actorId ? BigInt(actorId) : undefined,
    created_at: now,
    updated_at: now,
  });
  await logActivity({
    actorId,
    model: "Attendance",
    modelId: id,
    action: "created",
  });
  if (intimeStr) {
    void notifyParentsOfMark(input.student_id, "drop", intimeStr, actorId);
  }
  if (outtimeStr) {
    void notifyParentsOfMark(input.student_id, "pick", outtimeStr, actorId);
  }
  return id;
}

export async function markStudentAbsent(
  input: MarkAbsentInput,
  actorId: number | null,
): Promise<number> {
  /*
   * One record a day. A child who was dropped off is not absent, and one already
   * marked absent — by hand or by the nightly job — would otherwise get a second
   * row that every count then reads twice.
   */
  /* A day the child is not due in is not one they can miss. */
  const kid = await repo.kidAttendDays(input.student_id);
  if (kid && !attendsOn(kid.attend_days, input.date)) {
    throw new ApiError(
      `${kid.name ?? "This student"} does not attend on ${weekdayName(input.date)}, so they cannot be marked absent that day.`,
      422,
    );
  }

  const existing = await repo.findStudentAttendance(
    input.student_id,
    input.date,
  );
  if (existing) {
    throw new ApiError(
      existing.status === 0
        ? "This student is already marked absent for this day."
        : "This student already has attendance for this day.",
      422,
    );
  }

  const now = new Date();
  const id = await repo.createAttendance({
    kid_id: BigInt(input.student_id),
    date: repo.dateAt(input.date),
    type: ATTENDANCE_TYPE.STUDENT,
    status: 0,
    absent_date: repo.dateAt(input.date),
    // A `@db.Time` column is read back in UTC; written the same way, so the
    // time shown is the time picked whatever clock the server keeps.
    absent_time: parseTimeOfDay(input.absent_time),
    absent_note: input.absent_note ?? undefined,
    created_by: actorId ? BigInt(actorId) : undefined,
    created_at: now,
    updated_at: now,
  });
  await logActivity({
    actorId,
    model: "Attendance",
    modelId: id,
    action: "created",
  });
  return id;
}

export async function markTeacherAttendance(
  input: MarkTeacherInput,
  actorId: number | null,
  files?: { checkIn?: Uploadable | null; checkOut?: Uploadable | null },
  user?: AuthUser,
): Promise<number> {
  // Writing somebody else's day is the office's job. A teacher's own punch goes
  // through the QR check-in, and this refuses anything but their own row.
  if (user && !isAdminRole(user.role)) {
    const own = await repo.findTeacherByUserId(user.id);
    if (!own || Number(own.id) !== input.teacher_id) {
      throw new ApiError(
        "You can only record your own attendance. The office records everyone else's.",
        403,
      );
    }
  }

  const now = new Date();
  const dir = `attendance/${input.date}`;
  const inSign = files?.checkIn
    ? (await saveUpload(files.checkIn, dir)).path
    : undefined;
  const outSign = files?.checkOut
    ? (await saveUpload(files.checkOut, dir)).path
    : undefined;
  const open = await repo.openTeacherSession(input.teacher_id, input.date);
  const intimeStr = combine(input.date, input.intime);
  const outtimeStr = combine(input.date, input.outtime);

  if (open && (outtimeStr || outSign)) {
    assertOutNotBeforeIn(open.intime, outtimeStr);
    const total =
      open.intime && outtimeStr
        ? String(minutesBetween(open.intime, outtimeStr))
        : open.totaltime;
    await repo.updateAttendance(Number(open.id), {
      outtime: outtimeStr ?? open.outtime,
      out_file_name: outSign ?? open.out_file_name,
      sign_url: dir,
      totaltime: total,
      status: input.status,
      updated_at: now,
    });
    return Number(open.id);
  }

  assertOutNotBeforeIn(intimeStr, outtimeStr);
  const id = await repo.createAttendance({
    teacher_id: input.teacher_id,
    date: repo.dateAt(input.date),
    type: ATTENDANCE_TYPE.TEACHER,
    status: input.status,
    intime: intimeStr,
    outtime: outtimeStr,
    in_file_name: inSign,
    out_file_name: outSign,
    sign_url: inSign || outSign ? dir : undefined,
    totaltime:
      intimeStr && outtimeStr
        ? String(minutesBetween(intimeStr, outtimeStr))
        : undefined,
    created_at: now,
    updated_at: now,
  });
  return id;
}

export async function updateAbsentNote(
  id: number,
  note: string | null,
  actorId: number | null,
): Promise<boolean> {
  const existing = await repo.findAttendance(id);
  if (!existing) return false;
  await repo.updateAttendance(id, {
    absent_note: note,
    updated_at: new Date(),
  });
  await logActivity({
    actorId,
    model: "Attendance",
    modelId: id,
    action: "updated",
    // Free text about the child: said to have changed, not copied.
    changes: {
      fields: auditDiff(
        { absent_note: existing.absent_note },
        { absent_note: note },
      ),
    },
  });
  return true;
}

/**
 * The child an attendance row belongs to, or null for a staff row (and for one
 * that is not there at all).
 *
 * A punch is edited and removed by its own id, so this is how the caller asks
 * whose day it is before touching it.
 */
export async function attendanceKidId(id: number): Promise<number | null> {
  const row = await repo.findAttendance(id);
  return row?.kid_id != null ? Number(row.kid_id) : null;
}

export async function deleteAttendance(
  id: number,
  actorId: number | null,
): Promise<boolean> {
  const existing = await repo.findAttendance(id);
  if (!existing) return false;
  await repo.deleteAttendance(id, actorId);
  await logActivity({
    actorId,
    model: "Attendance",
    modelId: id,
    action: "deleted",
  });
  return true;
}

/** Single student's day attendance (legacy API `getStudentAttendance`). */
/**
 * One child's attendance across a span of days, oldest first.
 *
 * The single-day read above answers "was the child in today"; a month of them
 * is what a card on the parent's home screen draws — present days, absences,
 * the shape of the month. Asking for thirty days one request at a time is
 * thirty requests, so the span is one.
 *
 * Only the days with a row come back: a day nobody marked is not an absence,
 * and saying so is the reader's job, not this one's.
 */
export async function getStudentAttendanceSpan(
  kidId: number,
  from: string,
  to: string,
) {
  const rows = await repo.studentAttendanceRange([kidId], from, to);
  return rows
    .map((r) => ({
      date: dateOnly(r.date),
      status: r.status,
      intime: r.intime,
      outtime: r.outtime,
    }))
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
}

/**
 * What the family answered on that morning's drop-off.
 *
 * Only the answers filed against this child and this day: the ones written
 * before the drop-off carried them have no child and no date, and guessing
 * which child a pile of old answers belonged to would be worse than saying
 * nothing.
 */
async function answersForDay(
  kidId: number,
  date: string,
): Promise<{ question: string | null; answer: string | null }[]> {
  const rows = await questionsRepo.responsesForKidDay(
    kidId,
    new Date(`${date}T00:00:00.000Z`),
  );
  if (rows.length === 0) return [];

  const optionIds = rows.flatMap((r) =>
    (r.options_ids ?? "")
      .split(",")
      .map((piece) => Number(piece.trim()))
      .filter((n) => Number.isFinite(n) && n > 0),
  );
  const options = await questionsRepo.optionAnswersByIds([
    ...new Set(optionIds),
  ]);

  return Promise.all(
    rows.map(async (row) => {
      const question =
        row.question_id != null
          ? await questionsRepo.findQuestion(Number(row.question_id))
          : null;
      const answer = (row.options_ids ?? "")
        .split(",")
        .map((piece) => options.get(Number(piece.trim())))
        .filter(Boolean)
        .join(", ");
      return {
        question: question?.question ?? null,
        answer: answer || null,
      };
    }),
  );
}

export async function getStudentAttendance(kidId: number, date: string) {
  const a = await repo.findStudentAttendance(kidId, date);
  if (!a) return null;
  return {
    id: Number(a.id),
    kid_id: a.kid_id ? Number(a.kid_id) : null,
    date: dateOnly(a.date),
    status: a.status,
    /* The clock, not the timestamp: this is read by a person looking at one
       day, and "2026-09-08 10:12:23" answers a question nobody asked. */
    intime: formatClock(a.intime),
    outtime: formatClock(a.outtime),
    totaltime: a.totaltime,
    in_sign_url: formatAttendanceSignUrl(a.sign_url, a.in_file_name),
    out_sign_url: formatAttendanceSignUrl(a.sign_url, a.out_file_name),
    droped_by_name: a.droped_by_name,
    picked_by_name: a.picked_by_name,
    /*
     * What the family answered that morning.
     *
     * The questions are asked while the child is handed over, so they belong to
     * the day as much as the time does — and reading a day back without them
     * leaves out the half that says how the child arrived.
     */
    answers: await answersForDay(kidId, date),
  };
}

/** "Friday" for a `YYYY-MM-DD` date — a weekend day by its own name too. */
function weekdayName(isoDate: string): string {
  const day = isoWeekday(isoDate);
  return (
    SCHOOL_WEEKDAYS.find((d) => d.value === day)?.name ??
    (day === 6 ? "Saturday" : "Sunday")
  );
}
