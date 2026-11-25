import "server-only";

import { dateOnly } from "@/lib/serialize";
/**
 * Staff attendance, read the way the children's is.
 *
 * The same three questions, and the office asks them of staff every day it asks
 * them of the children: who was in today, who never came, and what a person's
 * month looks like. It was a flat list of sessions until now — one row per
 * sign-in, so somebody who stepped out twice appeared three times and no row
 * could say whether that was one day or three.
 *
 * The difference from a child's register is the only thing that matters here: a
 * member of staff signs in and out as often as the day asks for it, so a day is
 * a list of sessions, not a pair of times. Every view keeps all of them — the
 * day's row shows the first arrival, the last departure and how many sessions
 * lie between, and opening the day shows each one.
 */
import { formatClock, minutesBetween } from "@/lib/time";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as repo from "@/server/repositories/attendance.repository";
import { attendsOn } from "@/features/students/lib/attend-days";

import { nowInAttendanceTz } from "../clock";
import { cutoffPassed, notArrivedNote } from "../lib/absence-window";
import { isSchoolDay } from "./expected-students";

/** One session: an arrival, and the departure that closed it (or none yet). */
export interface StaffSession {
  attendance_id: number;
  intime: string | null;
  outtime: string | null;
  in_sign_url: string | null;
  out_sign_url: string | null;
}

/** One member of staff on one day. */
export interface StaffDayItem {
  teacher_id: number;
  name: string | null;
  designation: string | null;
  date: string;
  /** Present the moment there is a session. */
  present: boolean;
  /**
   * Missing, as opposed to simply not here yet.
   *
   * Before the day's cutoff nobody is absent — somebody who walks in at nine is
   * not late, they are arriving. The daily list used to call every empty row
   * absent while the Absent list, which does respect the cutoff, showed nobody
   * at all: two screens disagreeing about the same morning.
   */
  absent: boolean;
  /** Whether this is one of their working days — a part-timer's day off is not. */
  scheduled: boolean;
  first_in: string | null;
  last_out: string | null;
  /** Still in the building: a session was opened and never closed. */
  still_in: boolean;
  sessions: number;
}

/** One day of one person's month. */
export interface StaffMonthDay {
  date: string;
  sessions: number;
  first_in: string | null;
  last_out: string | null;
  minutes: number;
}

/** A path into a stored signature, or nothing. */
function signUrl(
  stored: string | null | undefined,
  fileName: string | null | undefined,
): string | null {
  if (!fileName) return null;
  if (fileName.startsWith("http") || fileName.startsWith("/")) return fileName;
  const folder = (stored ?? "").replace(/\/+$/, "");
  return folder ? `${folder}/${fileName}` : fileName;
}

/**
 * Who was in on one day — one row per person, however many times they signed in.
 *
 * Everyone on the books is listed, not only those who came: a register that
 * shows nine names on a day twelve people were expected is not a register. Who
 * is missing is the whole point of reading it in the morning, so the absent are
 * in the same list, marked as such — and marked only once the day's cutoff has
 * passed, because somebody who arrives at half past nine was never absent.
 */
export async function listStaffDay(query: {
  date: string;
  search?: string;
  page: number;
  pageSize: number;
}): Promise<PageResult<StaffDayItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const staff = await repo.activeTeachers(query.search);
  if (staff.length === 0) return pageResult([], 0, page);

  const sessions = await repo.teacherSessions({
    date: query.date,
    teacherIds: staff.map((t) => Number(t.id)),
  });

  /* Whether the day is far enough along to call anybody missing. */
  const countsAsAbsent =
    cutoffPassed(nowInAttendanceTz(), query.date) &&
    (await isSchoolDay(query.date));

  const byTeacher = new Map<number, typeof sessions>();
  for (const row of sessions) {
    const id = Number(row.teacher_id);
    if (!id) continue;
    byTeacher.set(id, [...(byTeacher.get(id) ?? []), row]);
  }

  const items: StaffDayItem[] = staff.map((t) => {
    const id = Number(t.id);
    const mine = byTeacher.get(id) ?? [];
    const opened = mine.filter((r) => r.intime);
    /* A part-timer's day off is not a day they missed. */
    const scheduled = attendsOn(t.work_days, query.date);
    return {
      teacher_id: id,
      name: t.name ?? null,
      designation: t.designation ?? null,
      date: query.date,
      present: mine.length > 0,
      absent: countsAsAbsent && scheduled && mine.length === 0,
      scheduled,
      first_in: formatClock(opened[0]?.intime ?? null),
      last_out: formatClock(
        mine.filter((r) => r.outtime).at(-1)?.outtime ?? null,
      ),
      still_in: mine.some((r) => r.intime && !r.outtime),
      sessions: mine.length,
    };
  });

  /* The ones who came first, then the ones who did not — each by name. */
  items.sort((a, b) => {
    if (a.present !== b.present) return a.present ? -1 : 1;
    return (a.name ?? "").localeCompare(b.name ?? "");
  });

  const start = (query.page - 1) * query.pageSize;
  return pageResult(
    items.slice(start, start + query.pageSize),
    items.length,
    page,
  );
}

/**
 * Who never came in on a day.
 *
 * Staff have no room to be expected in, so "expected" is simply everyone on the
 * books; the day itself is the other half of the question and a Saturday, or a
 * day outside the school's quarters, has nobody absent from it. Before the
 * cutoff hour today's answer is empty on purpose — the day is still filling up.
 */
export async function listStaffAbsent(query: {
  date: string;
  search?: string;
  page: number;
  pageSize: number;
}): Promise<PageResult<StaffDayItem>> {
  const page = { page: query.page, pageSize: query.pageSize };

  const day = await listStaffDay({ ...query, page: 1, pageSize: 100_000 });
  /* `absent` already carries the cutoff and the school day — one rule, read in
     both places, so the two lists cannot disagree. */
  const missing = day.items.filter((row) => row.absent);
  const start = (query.page - 1) * query.pageSize;
  return pageResult(
    missing.slice(start, start + query.pageSize),
    missing.length,
    page,
  );
}

/** The note an absent staff row carries — the same wording the children's does. */
export const staffAbsentNote = notArrivedNote;

/**
 * One person's month, a day at a time.
 *
 * Only the days they were in come back; a day with no row is a day the reader's
 * own calendar draws as empty. Each day carries its session count, because two
 * sessions and eight hours is a different day from one session and eight hours.
 */
export async function staffMonth(
  teacherId: number,
  from: string,
  to: string,
): Promise<StaffMonthDay[]> {
  const rows = await repo.teacherSessions({ teacherId, from, to });

  const byDay = new Map<string, StaffMonthDay>();
  for (const row of rows) {
    const date = dateOnly(row.date);
    if (!date) continue;
    const day = byDay.get(date) ?? {
      date,
      sessions: 0,
      first_in: null,
      last_out: null,
      minutes: 0,
    };
    day.sessions += 1;
    day.first_in = day.first_in ?? formatClock(row.intime);
    if (row.outtime) day.last_out = formatClock(row.outtime);
    day.minutes += minutesBetween(row.intime, row.outtime);
    byDay.set(date, day);
  }

  return [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * One person's day, session by session.
 *
 * This is the view a flat list could never give: three arrivals and two
 * departures are three lines here, in the order they happened, with the
 * signature each was given.
 */
export async function staffDay(
  teacherId: number,
  date: string,
): Promise<StaffSession[]> {
  const rows = await repo.teacherSessions({ teacherId, date });
  return rows.map((r) => ({
    attendance_id: Number(r.id),
    intime: formatClock(r.intime),
    outtime: formatClock(r.outtime),
    in_sign_url: signUrl(r.sign_url, r.in_file_name),
    out_sign_url: signUrl(r.sign_url, r.out_file_name),
  }));
}
