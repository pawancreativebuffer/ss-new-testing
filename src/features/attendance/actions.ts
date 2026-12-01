"use server";

/**
 * Server actions for the Attendance feature (web UI). Authenticates via the session cookie
 * and enforces the school-portal roles, then delegates to the attendance service. Mirrors
 * the legacy `schoolManagement\AttendancesController` (CLAUDE.md §4). Non-admin teachers are
 * scoped to the students in their assigned rooms (legacy `KidsController` room scope, shared
 * via `resolveTeacherKidScope`); the mark forms post `FormData` so the captured check-in/out
 * signatures upload.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { ROLE, SCHOOL_PORTAL_ROLES, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { canReadKid } from "@/server/auth/kid-access";
import { getCurrentUser } from "@/server/auth/session";
import { ApiError, fileOrKey } from "@/server/http";
import { can, officeCan } from "@/server/rbac/access";
import type { PageResult } from "@/server/repositories/_shared";
import * as attendanceRepo from "@/server/repositories/attendance.repository";
import { resolveTeacherKidScope } from "@/server/scope";
import type { Uploadable } from "@/server/storage";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

import {
  absentAttendanceQuerySchema,
  markAbsentSchema,
  markStudentSchema,
  markTeacherSchema,
  monthlyAttendanceQuerySchema,
  presentAttendanceQuerySchema,
  staffDayQuerySchema,
  studentAttendanceQuerySchema,
  teacherAttendanceQuerySchema,
  updateAbsentNoteSchema,
} from "./schemas";
import {
  attendanceKidId,
  deleteAttendance,
  getStudentAttendance,
  getStudentAttendanceSpan,
  listAbsentAttendance,
  listMonthlyAttendance,
  listPresentAttendance,
  listStudentAttendance,
  listTeacherAttendance,
  markStudentAbsent,
  markStudentAttendance,
  markTeacherAttendance,
  updateAbsentNote,
} from "./services/attendance.service";
import {
  listStaffAbsent,
  listStaffDay,
  staffDay,
  staffMonth,
  type StaffDayItem,
  type StaffMonthDay,
  type StaffSession,
} from "./services/staff-attendance.service";
import type {
  AbsentAttendanceItem,
  MonthlyAttendanceItem,
  PresentAttendanceItem,
  StudentAttendanceItem,
  TeacherAttendanceItem,
} from "./types";

type ActionResult =
  | { ok: true; id?: number }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

const emptyPage = {
  items: [],
  page: 1,
  pageSize: 10,
  total: 0,
  totalPages: 1,
};

/** What a teacher is told about a child who is not on their roster. */
const NOT_YOUR_STUDENT = "This student isn't in your rooms.";

/** What a teacher is told when the row is a member of staff's day. */
const STAFF_DAY_IS_OFFICES = "Only the office can change staff attendance.";

/** The two screens this file answers for, as the Roles page names them. */
const STUDENTS = "student_attendance";
const STAFF = "staff_attendance";

/**
 * May this caller touch this attendance row?
 *
 * A punch is edited and removed by its own id, so the row itself has to say
 * whose day it is. A staff row carries `type = 1` and no `kid_id`, which is why
 * `kidId != null && !canReadKid(...)` failed open: the `!= null` short-circuit
 * read "no child on this row" as "nothing to check", and a teacher could
 * delete any member of staff's or any admin's punch — the rows payroll is
 * summed from. A row with no child is the office's, and so is a row that is not
 * there at all.
 */
async function mayUseAttendanceRow(
  user: AuthUser,
  attendanceId: number,
  /* Removing a row is Admin for a written role; changing it is Write. */
  needed: AccessLevel = "write",
): Promise<{ ok: true } | { ok: false; error: string }> {
  const kidId = await attendanceKidId(attendanceId);
  if (kidId == null) {
    return (await officeCan(user, STAFF, needed))
      ? { ok: true }
      : { ok: false, error: STAFF_DAY_IS_OFFICES };
  }
  /* A written role changes a child's day only with Write on attendance. */
  if (user.role === ROLE.CUSTOM && !(await can(user, STUDENTS, needed))) {
    return { ok: false, error: NOT_YOUR_STUDENT };
  }
  return (await canReadKid(user, kidId, STUDENTS))
    ? { ok: true }
    : { ok: false, error: NOT_YOUR_STUDENT };
}

/**
 * The signed-in member of staff, or null.
 *
 * Staff under a written role are let in by their level on `module` — `null`
 * for a person's own days, which every member of staff may read and punch.
 * The built-in roles answer as they always have.
 */
async function requireSchoolUser(
  module: string | null = STUDENTS,
  needed: AccessLevel = "read",
): Promise<AuthUser | null> {
  const user = await getCurrentUser();
  /*
   * No session is not an empty school.
   *
   * The session lasts 540 minutes, so it runs out in the middle of an ordinary
   * afternoon — and every read in this file used to answer the expired one with
   * a tidy nothing: an empty page, an empty list, a count of zero. The roster
   * emptied with the user's own name still in the header, and the office read
   * it as the data being gone. A redirect on the page would not have caught
   * this, because the action runs whether or not a cookie came with it; so the
   * action says where to go. A role that simply has no business here still
   * answers as it did — that is a refusal, not a lost session.
   */
  if (!user) redirect(ROUTES.auth.login);
  if (user.role === ROLE.CUSTOM) {
    return module === null || (await can(user, module, needed)) ? user : null;
  }
  if (!SCHOOL_PORTAL_ROLES.includes(user.role as Role)) return null;
  return user;
}

/**
 * Who a whole-school list is about.
 *
 * The monthly and absent lists were never limited to a teacher's rooms; the
 * school's attendance is read whole. A written role reads the children its
 * role reaches.
 */
async function wholeSchoolScope(user: AuthUser): Promise<number[] | undefined> {
  return user.role === ROLE.CUSTOM
    ? resolveTeacherKidScope(user, STUDENTS)
    : undefined;
}

function fieldErrorsFrom(
  fieldErrors: Record<string, string[]>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(fieldErrors)) if (v[0]) out[k] = v[0];
  return out;
}

/**
 * A file from the form — the bytes, or a key for one already uploaded to S3.
 *
 * The browser uploads straight to the bucket now and sends `<field>_key`; a
 * form that still posts the bytes keeps working unchanged.
 */
async function fileFrom(
  formData: FormData,
  key: string,
): Promise<Uploadable | null> {
  return fileOrKey(formData, key);
}

/* ----------------------------------- lists ----------------------------------- */

export async function listStudentAttendanceAction(
  input: unknown,
): Promise<PageResult<StudentAttendanceItem>> {
  const user = await requireSchoolUser();
  if (!user) return emptyPage;
  const query = studentAttendanceQuerySchema.parse(input ?? {});
  return listStudentAttendance(
    query,
    await resolveTeacherKidScope(user, STUDENTS),
  );
}

export async function listMonthlyAttendanceAction(
  input: unknown,
): Promise<PageResult<MonthlyAttendanceItem>> {
  const user = await requireSchoolUser();
  if (!user) return emptyPage;
  const query = monthlyAttendanceQuerySchema.parse(input ?? {});
  // Monthly is NOT teacher-scoped — the legacy `monthlyindex` has its teacher filter commented
  // out, so a teacher sees the whole-school monthly summary (all students).
  return listMonthlyAttendance(query, await wholeSchoolScope(user));
}

/**
 * One child's month, and one child's day.
 *
 * The calendar asks for the month; opening a day on it asks for that day. Both
 * are read by whoever the child belongs to — the office, their teacher, their
 * family — and the check is the same one the phone's endpoint makes.
 */
export async function studentMonthAction(
  kidId: number,
  from: string,
  to: string,
): Promise<
  {
    date: string | null;
    status: number | null;
    intime: string | null;
    outtime: string | null;
  }[]
> {
  const user = await requireSchoolUser();
  if (!user) return [];
  const scope = await resolveTeacherKidScope(user, STUDENTS);
  if (scope && !scope.includes(kidId)) return [];
  return getStudentAttendanceSpan(kidId, from, to);
}

export async function studentDayAction(kidId: number, date: string) {
  const user = await requireSchoolUser();
  if (!user) return null;
  const scope = await resolveTeacherKidScope(user, STUDENTS);
  if (scope && !scope.includes(kidId)) return null;
  return getStudentAttendance(kidId, date);
}

/**
 * Staff, read the way the children are.
 *
 * The office's own views: the day's register, the people missing from it, a
 * person's month and a day of it session by session. A teacher is not given the
 * school's staff list — their own days are "My Attendance" — so these are the
 * office's alone.
 */
export async function listStaffDayAction(
  input: unknown,
): Promise<PageResult<StaffDayItem>> {
  const user = await requireSchoolUser(STAFF);
  if (!user || !(await officeCan(user, STAFF, "read"))) return emptyPage;
  return listStaffDay(staffDayQuerySchema.parse(input ?? {}));
}

export async function listStaffAbsentAction(
  input: unknown,
): Promise<PageResult<StaffDayItem>> {
  const user = await requireSchoolUser(STAFF);
  if (!user || !(await officeCan(user, STAFF, "read"))) return emptyPage;
  return listStaffAbsent(staffDayQuerySchema.parse(input ?? {}));
}

/**
 * A member of staff's own month, and a day of it.
 *
 * The office's versions above answer about anybody; these answer about the
 * person asking, and about nobody else — the id is never taken from the caller.
 * Their own attendance is read as a month on the phone, and this is the same
 * page on the web.
 */
export async function myStaffMonthAction(
  from: string,
  to: string,
): Promise<StaffMonthDay[]> {
  const user = await requireSchoolUser(null);
  if (!user) return [];
  const teacher = await attendanceRepo.findTeacherByUserId(user.id);
  if (!teacher) return [];
  return staffMonth(Number(teacher.id), from, to);
}

export async function myStaffDayAction(date: string): Promise<StaffSession[]> {
  const user = await requireSchoolUser(null);
  if (!user) return [];
  const teacher = await attendanceRepo.findTeacherByUserId(user.id);
  if (!teacher) return [];
  return staffDay(Number(teacher.id), date);
}

export async function staffMonthAction(
  teacherId: number,
  from: string,
  to: string,
): Promise<StaffMonthDay[]> {
  const user = await requireSchoolUser(STAFF);
  if (!user || !(await officeCan(user, STAFF, "read"))) return [];
  return staffMonth(teacherId, from, to);
}

export async function staffDayAction(
  teacherId: number,
  date: string,
): Promise<StaffSession[]> {
  const user = await requireSchoolUser(STAFF);
  if (!user || !(await officeCan(user, STAFF, "read"))) return [];
  return staffDay(teacherId, date);
}

export async function listAbsentAttendanceAction(
  input: unknown,
): Promise<PageResult<AbsentAttendanceItem>> {
  const user = await requireSchoolUser();
  if (!user) return emptyPage;
  const query = absentAttendanceQuerySchema.parse(input ?? {});
  // Absent is NOT teacher-scoped either (legacy `absentindex` teacher filter is commented out).
  return listAbsentAttendance(query, await wholeSchoolScope(user));
}

export async function listPresentAttendanceAction(
  input: unknown,
): Promise<PageResult<PresentAttendanceItem>> {
  const user = await requireSchoolUser();
  if (!user) return emptyPage;
  const query = presentAttendanceQuerySchema.parse(input ?? {});
  return listPresentAttendance(
    query,
    await resolveTeacherKidScope(user, STUDENTS),
  );
}

export async function listTeacherAttendanceAction(
  input: unknown,
): Promise<PageResult<TeacherAttendanceItem>> {
  const user = await requireSchoolUser(null);
  if (!user) return emptyPage;
  const query = teacherAttendanceQuerySchema.parse(input ?? {});
  // Scoped by the caller: the portal lets teachers in too, and a teacher's own
  // days are the only ones that are theirs to read.
  return listTeacherAttendance(query, user);
}

/* --------------------------------- exports ----------------------------------- */

export async function exportStudentAttendanceAction(
  input: unknown,
): Promise<StudentAttendanceItem[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  const base = studentAttendanceQuerySchema.parse(input ?? {});
  const result = await listStudentAttendance(
    { ...base, page: 1, pageSize: 5000 },
    await resolveTeacherKidScope(user, STUDENTS),
  );
  return result.items;
}

export async function exportMonthlyAttendanceAction(
  input: unknown,
): Promise<MonthlyAttendanceItem[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  const base = monthlyAttendanceQuerySchema.parse(input ?? {});
  const result = await listMonthlyAttendance(
    { ...base, page: 1, pageSize: 5000 },
    await wholeSchoolScope(user),
  );
  return result.items;
}

export async function exportPresentAttendanceAction(
  input: unknown,
): Promise<PresentAttendanceItem[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  const base = presentAttendanceQuerySchema.parse(input ?? {});
  const result = await listPresentAttendance(
    { ...base, page: 1, pageSize: 5000 },
    await resolveTeacherKidScope(user, STUDENTS),
  );
  return result.items;
}

export async function exportAbsentAttendanceAction(
  input: unknown,
): Promise<AbsentAttendanceItem[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  const base = absentAttendanceQuerySchema.parse(input ?? {});
  const result = await listAbsentAttendance(
    { ...base, page: 1, pageSize: 5000 },
    await wholeSchoolScope(user),
  );
  return result.items;
}

export async function exportTeacherAttendanceAction(
  input: unknown,
): Promise<TeacherAttendanceItem[]> {
  const user = await requireSchoolUser(null);
  if (!user) return [];
  const base = teacherAttendanceQuerySchema.parse(input ?? {});
  // Scoped by the caller, as the list is: a teacher exports their own days.
  const result = await listTeacherAttendance(
    { ...base, page: 1, pageSize: 5000 },
    user,
  );
  return result.items;
}

/* ----------------------------------- writes ---------------------------------- */

/** Mark/update a student's attendance for a date. FormData carries optional signatures. */
export async function markStudentAttendanceAction(
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireSchoolUser(STUDENTS, "write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };

  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("payload") ?? "{}"));
  } catch {
    return {
      ok: false,
      error: "We could not read what was sent. Please try again.",
    };
  }
  const parsed = markStudentSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      ),
    };
  }

  /* A teacher marks the children on their own roster; the office anyone. The
     list already hands a teacher only their own, but the id travels with the
     request, so it is the id that is checked. */
  if (!(await canReadKid(user, parsed.data.student_id, STUDENTS))) {
    return { ok: false, error: NOT_YOUR_STUDENT };
  }

  let id: number;
  try {
    id = await markStudentAttendance(parsed.data, user.id, {
      checkIn: await fileFrom(formData, "in_sign"),
      checkOut: await fileFrom(formData, "out_sign"),
    });
  } catch (err) {
    if (err instanceof ApiError) return { ok: false, error: err.message };
    throw err;
  }
  revalidatePath(ROUTES.schoolAdmin.attendance);
  return { ok: true, id };
}

export async function markStudentAbsentAction(
  input: unknown,
): Promise<ActionResult> {
  const user = await requireSchoolUser(STUDENTS, "write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const parsed = markAbsentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      ),
    };
  }
  if (!(await canReadKid(user, parsed.data.student_id, STUDENTS))) {
    return { ok: false, error: NOT_YOUR_STUDENT };
  }
  let id: number;
  try {
    id = await markStudentAbsent(parsed.data, user.id);
  } catch (err) {
    if (err instanceof ApiError) return { ok: false, error: err.message };
    throw err;
  }
  revalidatePath(ROUTES.schoolAdmin.attendance);
  return { ok: true, id };
}

/** Mark/update a teacher's attendance for a date (legacy `storeTeacherAttandance`). */
export async function markTeacherAttendanceAction(
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireSchoolUser(null);
  if (!user)
    return {
      ok: false,
      error: "Your session has expired. Please sign in again.",
    };

  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("payload") ?? "{}"));
  } catch {
    return {
      ok: false,
      error: "We could not read what was sent. Please try again.",
    };
  }
  const parsed = markTeacherSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      ),
    };
  }
  let id: number;
  try {
    id = await markTeacherAttendance(
      parsed.data,
      user.id,
      {
        checkIn: await fileFrom(formData, "in_sign"),
        checkOut: await fileFrom(formData, "out_sign"),
      },
      // Scoped by the caller — a teacher may only write their own day.
      user,
    );
  } catch (err) {
    if (err instanceof ApiError) return { ok: false, error: err.message };
    throw err;
  }
  revalidatePath(ROUTES.schoolAdmin.attendance);
  return { ok: true, id };
}

export async function updateAbsentNoteAction(
  input: unknown,
): Promise<ActionResult> {
  const user = await requireSchoolUser(null);
  if (!user)
    return {
      ok: false,
      error: "Your session has expired. Please sign in again.",
    };
  const parsed = updateAbsentNoteSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "A note is required." };
  }
  /* The note hangs off one child's day, so that child decides who may write
     it — the row itself says which, not the page. */
  const allowed = await mayUseAttendanceRow(user, parsed.data.id);
  if (!allowed.ok) return { ok: false, error: allowed.error };

  const ok = await updateAbsentNote(
    parsed.data.id,
    parsed.data.absent_note ?? null,
    user.id,
  );
  if (!ok)
    return {
      ok: false,
      error:
        "We could not find that attendance record. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.attendance);
  return { ok: true, id: parsed.data.id };
}

export async function deleteAttendanceAction(
  id: number,
): Promise<ActionResult> {
  const user = await requireSchoolUser(null);
  if (!user)
    return {
      ok: false,
      error: "Your session has expired. Please sign in again.",
    };
  const allowed = await mayUseAttendanceRow(user, id, "admin");
  if (!allowed.ok) return { ok: false, error: allowed.error };
  const ok = await deleteAttendance(id, user.id);
  if (!ok)
    return {
      ok: false,
      error:
        "We could not find that attendance record. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.attendance);
  return { ok: true };
}
