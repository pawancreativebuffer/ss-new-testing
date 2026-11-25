import "server-only";

/**
 * Payroll business logic — groups teacher attendance punches into teacher-day rows and runs
 * the salary calculation (`lib/salary-calc`) over each, reproducing the legacy
 * `PayrollController::index` (CLAUDE.md §4, §8): non-admin teachers see only their own days,
 * the date range defaults to the current month (teacher) or today (school admin), and the
 * `timestatus` filter narrows to Completed / Not Completed. Detail lists the day's individual
 * punches; delete cascades punches + persisted salaries.
 */
import { ATTENDANCE_TYPE, ROLE } from "@/config/constants";
import { formatDate } from "@/lib/format";
import { matchesSearch } from "@/lib/name-search";
import { calculateSalaryDay, holidayCount } from "@/lib/salary-calc";
import { dateOnly } from "@/lib/serialize";
import {
  formatClock,
  formatTimeOfDay,
  minutesBetween,
  parseTimeToMinutes,
} from "@/lib/time";
import { logActivity } from "@/server/audit";
import { can } from "@/server/rbac/access";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import { dateAt } from "@/server/repositories/attendance.repository";
import * as repo from "@/server/repositories/salaries.repository";
import * as teacherRepo from "@/server/repositories/teachers.repository";
import {
  joinStoredPath,
  resolveMediaUrl,
  saveUpload,
  type Uploadable,
} from "@/server/storage";
import { nowInAttendanceTz } from "@/features/attendance/clock";
import type { AuthUser } from "@/types";

import type {
  PayrollDetailQuery,
  PayrollListQuery,
  StorePayrollInput,
  UpdatePayrollInput,
} from "../schemas";
import type {
  PayrollDetailRow,
  PayrollItem,
  PayrollStaffSummary,
  TeacherOption,
} from "../types";

/* The school's day, not the server's. `nowInAttendanceTz` is what writes the
   attendance rows, and a server in UTC is four or five hours ahead of the
   school all evening — so this read tomorrow while the rows said today. */
function today(): string {
  return nowInAttendanceTz().date;
}

/** Combine a `yyyy-MM-dd` date + `"HH:mm"`/`"h:mm A"` time → stored datetime string, or null. */
function combine(date: string, time: string | null | undefined): string | null {
  const mins = parseTimeToMinutes(time);
  if (mins === null) return null;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date} ${p(Math.floor(mins / 60))}:${p(mins % 60)}:00`;
}

function monthBounds(): { from: string; to: string } {
  const d = new Date();
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  return {
    from: first.toISOString().slice(0, 10),
    to: last.toISOString().slice(0, 10),
  };
}

/** Resolve the teacher scope + effective date range from the query + role (legacy defaults). */
/**
 * Whether this person reads every member of staff's pay — the office, or a
 * written role with Read on Payroll. Anybody else reads their own.
 */
async function readsEveryonesPayroll(user: AuthUser): Promise<boolean> {
  if (user.role === ROLE.SCHOOL_ADMIN) return true;
  return user.role === ROLE.CUSTOM && (await can(user, "payroll", "read"));
}

async function resolveScope(query: PayrollListQuery, user: AuthUser) {
  /* The office is both of its roles. An Admin was being read as a teacher here
     and answered with their own days — or, having no teacher record at all,
     with nothing. Everywhere else in the app the two are the office together. */
  const isSchoolAdmin = await readsEveryonesPayroll(user);

  let teacherId: number | undefined;
  if (!isSchoolAdmin) {
    const teacher = await repo.findTeacherByUserId(user.id);
    teacherId = teacher ? Number(teacher.id) : -1;
  } else {
    teacherId = query.teacher_id;
  }

  let from: string | undefined;
  let to: string | undefined;
  if (query.from_date && query.to_date) {
    from = query.from_date;
    to = query.to_date;
  } else if (query.from_date) {
    from = to = query.from_date;
  } else if (query.to_date) {
    from = to = query.to_date;
  } else if (isSchoolAdmin) {
    from = to = today();
  } else {
    const m = monthBounds();
    from = m.from;
    to = m.to;
  }
  return { teacherId, from, to };
}

interface DayGroup {
  teacherId: number;
  dateRaw: string;
  dateObj: Date;
  shiftId: number | null;
  intime: string | null;
  outtime: string | null;
  spentMinutes: number;
  remarks: string | null;
}

/**
 * Every day the range holds, worked out but not yet paged.
 *
 * Two views read the same days: the list, which shows them one by one, and the
 * summary, which adds each person's up. Working them out twice would be two
 * places for the arithmetic to differ.
 */
async function payrollDays(
  query: PayrollListQuery,
  user: AuthUser,
): Promise<{
  items: PayrollItem[];
  from: string;
  to: string;
  teacherId?: number;
}> {
  const { teacherId, from, to } = await resolveScope(query, user);

  const punches = await repo.listTeacherPunches({ teacherId, from, to });

  // Group by teacher + date (first check-in, last check-out, summed minutes).
  const groups = new Map<string, DayGroup>();
  for (const p of punches) {
    if (p.teacher_id == null || !p.date) continue;
    const dateRaw = dateOnly(p.date) as string;
    const key = `${p.teacher_id}|${dateRaw}`;
    const g = groups.get(key) ?? {
      teacherId: Number(p.teacher_id),
      dateRaw,
      dateObj: p.date,
      shiftId: p.shift_id != null ? Number(p.shift_id) : null,
      intime: null,
      outtime: null,
      spentMinutes: 0,
      remarks: null,
    };
    if (g.intime == null && p.intime) g.intime = p.intime; // earliest (asc by id)
    if (p.outtime) g.outtime = p.outtime; // latest non-null
    if (p.remarks) g.remarks = p.remarks; // latest remarks
    if (g.shiftId == null && p.shift_id != null) g.shiftId = Number(p.shift_id);
    g.spentMinutes += Number(p.totaltime ?? 0) || 0;
    groups.set(key, g);
  }

  const groupList = [...groups.values()];

  /*
   * A punch with no shift on it still belongs to one.
   *
   * `attendances.shift_id` is null for every row the app has ever written —
   * the code that filled it read `teachers.shift_id`, a legacy column that is
   * null throughout. Without a shift the day falls back to a default 07:50 to
   * 15:50, so a teacher on a 10-to-6 shift who left at noon read as leaving
   * early and earned no overtime at all. The assignment is the truth, so it is
   * looked up here for anything the punch did not carry.
   */
  await Promise.all(
    groupList
      .filter((g) => g.shiftId == null)
      .map(async (g) => {
        g.shiftId = await teacherRepo.shiftIdForTeacherOn(
          g.teacherId,
          g.dateObj,
        );
      }),
  );
  const [shifts, teachers, specialDays] = await Promise.all([
    repo.shiftsByIds([
      ...new Set(
        groupList.map((g) => g.shiftId).filter((x): x is number => x != null),
      ),
    ]),
    repo.teachersByIds([...new Set(groupList.map((g) => g.teacherId))]),
    repo.activeCalendarSpecialDays(),
  ]);

  let items: PayrollItem[] = groupList.map((g) => {
    const shift = g.shiftId != null ? shifts.get(g.shiftId) : undefined;
    const teacher = teachers.get(g.teacherId);
    const salaryType = teacher?.salary_type ?? null;
    const calc = calculateSalaryDay({
      date: g.dateRaw,
      startTime: shift ? formatTimeOfDay(shift.start_time) : null,
      endTime: shift ? formatTimeOfDay(shift.end_time) : null,
      shiftHours: shift?.shift_hours ?? null,
      intime: g.intime,
      outtime: g.outtime,
      spentMinutes: g.spentMinutes,
      salary: teacher?.salary ?? 0,
      salaryType,
      holidays: holidayCount(g.dateRaw, salaryType, specialDays),
    });
    return {
      key: `${g.teacherId}|${g.dateRaw}`,
      teacher_id: g.teacherId,
      teacher_name: teacher?.name ?? null,
      date: formatDate(g.dateObj),
      date_raw: g.dateRaw,
      shift: shift?.name ?? null,
      checkin: formatClock(g.intime),
      checkout: formatClock(g.outtime),
      instatus: calc.instatus,
      instatus_detail: calc.instatusDetail,
      outstatus: calc.outstatus,
      outstatus_detail: calc.outstatusDetail,
      timestatus: calc.timestatus,
      totalhours: calc.totalHours,
      regular_minutes: calc.regularMinutes,
      overtime: calc.overtime,
      overtime_minutes: calc.overtimeMinutes,
      today_salary: calc.todaySalary,
      overtime_salary: calc.overtimeSalary,
      remarks: g.remarks,
    };
  });

  /*
   * Everyone the day was asked about, not only those who signed in.
   *
   * Payroll opened on a day used to show the two or three people who had
   * punched, which reads as "these are the staff" rather than "these are the
   * ones who came". A single day is a register — every member of staff is on
   * it, and the ones with nothing recorded carry zeroes and say Not Completed,
   * exactly as the attendance list beside it does.
   *
   * Only for one day. Over a week or a month the list is a row per day worked,
   * and padding it with an empty row per person per day would bury the days
   * that actually happened.
   */
  if (from === to) {
    const seen = new Set(groupList.map((g) => g.teacherId));
    const everyone = (await repo.allTeachers()).filter(
      (t) => (teacherId == null || t.id === teacherId) && !seen.has(t.id),
    );

    const missing = await Promise.all(
      everyone.map(async (t) => ({
        teacher: t,
        shiftId: await teacherRepo.shiftIdForTeacherOn(t.id, dateAt(from)),
      })),
    );
    const missingShifts = await repo.shiftsByIds([
      ...new Set(
        missing.map((m) => m.shiftId).filter((x): x is number => x != null),
      ),
    ]);

    for (const { teacher, shiftId } of missing) {
      const shift = shiftId != null ? missingShifts.get(shiftId) : undefined;
      const calc = calculateSalaryDay({
        date: from,
        startTime: shift ? formatTimeOfDay(shift.start_time) : null,
        endTime: shift ? formatTimeOfDay(shift.end_time) : null,
        shiftHours: shift?.shift_hours ?? null,
        intime: null,
        outtime: null,
        spentMinutes: 0,
        salary: teacher.salary ?? 0,
        salaryType: teacher.salary_type,
        holidays: holidayCount(from, teacher.salary_type, specialDays),
      });
      items.push({
        key: `${teacher.id}|${from}`,
        teacher_id: teacher.id,
        teacher_name: teacher.name,
        date: formatDate(dateAt(from)),
        date_raw: from,
        shift: shift?.name ?? null,
        checkin: null,
        checkout: null,
        instatus: calc.instatus,
        instatus_detail: calc.instatusDetail,
        outstatus: calc.outstatus,
        outstatus_detail: calc.outstatusDetail,
        timestatus: calc.timestatus,
        totalhours: calc.totalHours,
        regular_minutes: calc.regularMinutes,
        overtime: calc.overtime,
        overtime_minutes: calc.overtimeMinutes,
        today_salary: calc.todaySalary,
        overtime_salary: calc.overtimeSalary,
        remarks: null,
      });
    }

    /* The people who came first, then the rest — each by name. */
    items.sort((a, b) => {
      const worked = (i: PayrollItem) => (i.checkin ? 0 : 1);
      if (worked(a) !== worked(b)) return worked(a) - worked(b);
      return (a.teacher_name ?? "").localeCompare(b.teacher_name ?? "");
    });
  }

  /*
   * Completed and Not completed are questions about a day that was worked.
   *
   * A person with no punch at all is neither: they did not come. Their row is
   * carried in the unfiltered list — "who is not in yet" is worth reading — but
   * asking for Not completed and being handed the entire staff makes the filter
   * useless, and the same person then vanishes from the very same filter over a
   * week, because a week has no such row for them at all.
   */
  if (query.timestatus && query.timestatus !== "all") {
    items = items.filter(
      (i) =>
        Boolean(i.checkin) && i.timestatus.toLowerCase() === query.timestatus,
    );
  }

  /* Newest day first — within one day the order set above already holds, and
     a stable sort keeps it. */
  if (from !== to) items.sort((a, b) => (a.date_raw < b.date_raw ? 1 : -1));

  return { items, from, to, teacherId };
}

/** The days themselves, paged (legacy `index`). */
export async function listPayroll(
  query: PayrollListQuery,
  user: AuthUser,
): Promise<PageResult<PayrollItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const { items } = await payrollDays(query, user);
  /* The name, matched across the whole range before it is cut into pages —
     see `matchesSearch`. */
  const found = items.filter((day) =>
    matchesSearch(day.teacher_name, query.search),
  );
  const start = (query.page - 1) * query.pageSize;
  return pageResult(
    found.slice(start, start + query.pageSize),
    found.length,
    page,
  );
}

/**
 * One row per person for the whole range — the summary a week or a month is
 * read as.
 *
 * A range listed day by day puts the same name on the screen five times, and
 * the reader has to add it up themselves. So over a range each person is a
 * single row carrying what they actually earned, and the days behind it are
 * opened as a calendar — the same way a month of attendance is read.
 */
export async function listPayrollByStaff(
  query: PayrollListQuery,
  user: AuthUser,
): Promise<PageResult<PayrollStaffSummary>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const { items } = await payrollDays(query, user);

  const byStaff = new Map<number, PayrollStaffSummary>();
  for (const day of items) {
    const row = byStaff.get(day.teacher_id) ?? {
      teacher_id: day.teacher_id,
      teacher_name: day.teacher_name,
      days_worked: 0,
      total_minutes: 0,
      overtime_minutes: 0,
      total_pay: 0,
    };
    /* A day with no punch is still the person's day — it just adds nothing. */
    if (day.checkin) row.days_worked += 1;
    row.total_minutes += day.regular_minutes + day.overtime_minutes;
    row.overtime_minutes += day.overtime_minutes;
    row.total_pay += day.today_salary + day.overtime_salary;
    byStaff.set(day.teacher_id, row);
  }

  /*
   * Everybody on the books — but only when nothing was asked of them.
   *
   * A range answers "who worked" as well as "how much", so with no filter the
   * whole staff is listed and the ones who did nothing say zero. Ask for
   * Completed, though, and a person with no day at all is not an answer: the
   * padding used to be added after the filter had run, so every filter
   * returned the entire staff and opening one showed a month with nothing
   * completed in it.
   */
  if (!query.timestatus || query.timestatus === "all") {
    const { teacherId } = await resolveScope(query, user);
    for (const teacher of await repo.allTeachers()) {
      if (teacherId != null && teacher.id !== teacherId) continue;
      if (byStaff.has(teacher.id)) continue;
      byStaff.set(teacher.id, {
        teacher_id: teacher.id,
        teacher_name: teacher.name,
        days_worked: 0,
        total_minutes: 0,
        overtime_minutes: 0,
        total_pay: 0,
      });
    }
  }

  /* Searched after the padding, so a person with nothing in the range is
     found by name as well as somebody who worked. */
  const all = [...byStaff.values()]
    .filter((row) => matchesSearch(row.teacher_name, query.search))
    .sort((a, b) => {
      if (a.days_worked > 0 !== b.days_worked > 0) {
        return a.days_worked > 0 ? -1 : 1;
      }
      return (a.teacher_name ?? "").localeCompare(b.teacher_name ?? "");
    });

  const start = (query.page - 1) * query.pageSize;
  return pageResult(all.slice(start, start + query.pageSize), all.length, page);
}

/** Individual punches for a teacher-day (legacy `show`). */
export async function getPayrollDetail(
  query: PayrollDetailQuery,
  user: AuthUser,
): Promise<PayrollDetailRow[]> {
  // Non-admins can only view their own teacher record — the office is both of
  // its roles, as in `resolveScope` above.
  let teacherId = query.teacher_id;
  if (!(await readsEveryonesPayroll(user))) {
    const teacher = await repo.findTeacherByUserId(user.id);
    teacherId = teacher ? Number(teacher.id) : -1;
  }
  const [rows, teachers, specialDays] = await Promise.all([
    repo.teacherDayPunches(teacherId, query.date),
    repo.teachersByIds([teacherId]),
    repo.activeCalendarSpecialDays(),
  ]);
  const teacher = teachers.get(teacherId);
  const salaryType = teacher?.salary_type ?? null;
  const holidays = holidayCount(query.date, salaryType, specialDays);
  const salary = teacher && teacher.salary ? Number(teacher.salary) : 0;
  const shiftHours = 8;
  let oneMinutesSalary = 0;
  if (teacher && teacher.salary_type === "Hourly") {
    oneMinutesSalary = salary / 60;
  } else if (teacher && teacher.salary_type === "Weekly") {
    const workingDays = 5 - holidays;
    const onedaySalary = workingDays > 0 ? salary / workingDays : 0;
    const oneHrsSalary = onedaySalary / shiftHours;
    oneMinutesSalary = oneHrsSalary / 60;
  } else {
    const [y, m] = query.date.split("-").map(Number);
    const daysInMonth = new Date(y!, m!, 0).getDate();
    let weekends = 0;
    for (let day = 1; day <= daysInMonth; day++) {
      const dow = new Date(y!, m! - 1, day).getDay();
      if (dow === 0 || dow === 6) weekends++;
    }
    const workingDays = daysInMonth - weekends - holidays;
    const onedaySalary = workingDays > 0 ? salary / workingDays : 0;
    const oneHrsSalary = onedaySalary / shiftHours;
    oneMinutesSalary = oneHrsSalary / 60;
  }

  return Promise.all(
    rows.map(async (r) => {
      const minutes = Number(r.totaltime ?? 0) || 0;
      const h = Math.floor(minutes / 60);
      const m = minutes % 60;

      const inPath = joinStoredPath(
        r.sign_url,
        r.in_file_name,
        "storage/attendance",
      );

      const outPath = joinStoredPath(
        r.sign_url,
        r.out_file_name,
        "storage/attendance",
      );

      const [inSignUrl, outSignUrl] = await Promise.all([
        resolveMediaUrl(inPath, { category: "attendance", expiresIn: 3600 }),
        resolveMediaUrl(outPath, { category: "attendance", expiresIn: 3600 }),
      ]);

      return {
        id: Number(r.id),
        teacher_id: Number(r.teacher_id ?? query.teacher_id),
        date: r.date ? formatDate(r.date) : null,
        date_raw: (r.date ? dateOnly(r.date) : query.date) as string,
        name: teacher?.name ?? null,
        checkin: formatClock(r.intime),
        checkout: formatClock(r.outtime),
        in_sign_url: inSignUrl,
        out_sign_url: outSignUrl,
        totalhours: `${h} hrs ${m} mins`,
        leave_type: r.leaveType,
        today_salary: Number((minutes * oneMinutesSalary).toFixed(2)),
        remarks: r.remarks,
      };
    }),
  );
}

export async function deletePayrollDay(
  teacherId: number,
  date: string,
  actorId: number | null,
): Promise<void> {
  await repo.deleteTeacherDay(teacherId, date, actorId);
  await logActivity({
    actorId,
    model: "Attendance",
    modelId: teacherId,
    action: "deleted",
    changes: { teacher_id: teacherId, date },
  });
}

export async function listTeacherOptions(): Promise<TeacherOption[]> {
  return repo.listTeacherOptions();
}

export type StorePayrollResult =
  | { ok: true; id: number }
  | { ok: false; error: string; field?: string };

/**
 * Recompute a teacher-day from its persisted punches and replace the `salaries` row when the
 * day pays out (legacy `getCalculateAttendanceData` → `Salary::create`). Uses the canonical
 * `calculateSalaryDay` (shift-aware) so the persisted row matches the payroll list.
 */
async function persistDaySalary(
  teacherId: number,
  date: string,
  actorId: number | null,
): Promise<void> {
  const punches = await repo.teacherDayPunches(teacherId, date);
  if (punches.length === 0) return;

  let intime: string | null = null;
  let outtime: string | null = null;
  let shiftId: number | null = null;
  let spentMinutes = 0;
  for (const p of punches) {
    if (intime == null && p.intime) intime = p.intime; // earliest (asc by id)
    if (p.outtime) outtime = p.outtime; // latest non-null
    if (shiftId == null && p.shift_id != null) shiftId = Number(p.shift_id);
    spentMinutes += Number(p.totaltime ?? 0) || 0;
  }

  // Same fallback as the list: an older punch carries no shift, and the day
  // has to be worked out against the one the teacher was actually on.
  if (shiftId == null) {
    shiftId = await teacherRepo.shiftIdForTeacherOn(teacherId, dateAt(date));
  }

  const [shifts, teachers, specialDays] = await Promise.all([
    repo.shiftsByIds(shiftId != null ? [shiftId] : []),
    repo.teachersByIds([teacherId]),
    repo.activeCalendarSpecialDays(),
  ]);
  const shift = shiftId != null ? shifts.get(shiftId) : undefined;
  const teacher = teachers.get(teacherId);
  const salaryType = teacher?.salary_type ?? null;

  const calc = calculateSalaryDay({
    date,
    startTime: shift ? formatTimeOfDay(shift.start_time) : null,
    endTime: shift ? formatTimeOfDay(shift.end_time) : null,
    shiftHours: shift?.shift_hours ?? null,
    intime,
    outtime,
    spentMinutes,
    salary: teacher?.salary ?? 0,
    salaryType,
    holidays: holidayCount(date, salaryType, specialDays),
  });

  // Legacy persists a salaries row only when the day actually pays out.
  if (calc.todaySalary > 0) {
    await repo.replaceSalaryForDay(teacherId, date, {
      userId: actorId,
      net_pay: calc.todaySalary,
      over_time_pay: calc.overtimeSalary,
      current_salary: Math.trunc(teacher?.salary ?? 0),
      total_pay_salary: calc.todaySalary + calc.overtimeSalary,
      total_minutes: spentMinutes,
    });
  }
}

/**
 * Add a teacher-day attendance punch from the Payroll screen (legacy `storeAtteAndPayroll`).
 * School-Admin only (enforced in the action). Validates out > in and non-overlap with the
 * teacher's existing punches that day, stores the required signature, writes the attendance
 * row (type 1), then recomputes + persists the day's `salaries`.
 */
/**
 * Removes one punch out of a day.
 *
 * A day can hold several check-ins, and only one of them is usually the wrong
 * one — `deletePayrollDay` takes the lot, which is too blunt for a mistyped
 * second entry. Marked, not erased, and the day's pay is worked out again from
 * whatever punches are left. When none are left the salary row goes with them,
 * because a figure with nothing behind it is worse than no figure.
 */
export async function deletePayrollPunch(
  id: number,
  actorId: number | null,
): Promise<{ ok: boolean }> {
  const punch = await repo.findTeacherPunch(id);
  if (!punch || punch.teacher_id == null || !punch.date) return { ok: false };

  const teacherId = Number(punch.teacher_id);
  const date = dateOnly(punch.date) as string;

  await repo.softDeleteTeacherPunch(id, actorId);

  const left = await repo.teacherDayPunches(teacherId, date);
  if (left.length === 0) {
    await repo.softDeleteSalaryForDay(teacherId, date, actorId);
  } else {
    await persistDaySalary(teacherId, date, actorId);
  }
  return { ok: true };
}

/**
 * Corrects a punch that is already recorded.
 *
 * The same rules the create path applies — out after in, and no overlap with
 * the day's other punches — except that this punch is left out of its own
 * overlap check, or every edit would collide with itself. A new signature
 * replaces the old one; without one the punch keeps the signature it already
 * carries, because fixing a mistyped minute is not a fresh declaration.
 *
 * The day's salary is recomputed afterwards, so the figure follows the times
 * rather than being left as it was worked out from the wrong ones.
 */
export async function updatePayrollDay(
  input: UpdatePayrollInput,
  actorId: number | null,
  sign: Uploadable | null,
): Promise<StorePayrollResult> {
  const existingPunch = await repo.findTeacherPunch(input.id);
  if (!existingPunch) {
    return {
      ok: false,
      error:
        "We could not find that attendance record. It may have been removed.",
      field: "id",
    };
  }

  const intimeStr = combine(input.date, input.intime);
  if (!intimeStr)
    return { ok: false, error: "In-time is invalid.", field: "intime" };
  const outtimeStr = combine(input.date, input.outtime);

  if (outtimeStr && outtimeStr < intimeStr) {
    return {
      ok: false,
      error: "Out-time must be greater than in-time.",
      field: "outtime",
    };
  }

  const inMin = parseTimeToMinutes(input.intime);
  const outMin = parseTimeToMinutes(input.outtime);
  const incomingOut = outMin ?? inMin ?? 0;
  const sameDay = await repo.teacherDayPunches(input.teacher_id, input.date);
  for (const e of sameDay) {
    if (Number(e.id) === input.id) continue; // itself
    const eIn = clockMinutes(e.intime);
    if (eIn == null) continue;
    const eOut = clockMinutes(e.outtime) ?? eIn;
    if ((inMin ?? 0) < eOut && incomingOut > eIn) {
      return {
        ok: false,
        error: "Time range overlaps with an existing attendance record.",
        field: "intime",
      };
    }
  }

  const dir = `attendance/${input.date}`;
  const signPath = sign ? (await saveUpload(sign, dir)).path : null;
  const totaltime = outtimeStr
    ? String(minutesBetween(intimeStr, outtimeStr))
    : "0";

  await repo.updateTeacherAttendance(input.id, {
    intime: intimeStr,
    outtime: outtimeStr ?? null,
    totaltime,
    leaveType: input.leavetype ?? null,
    remarks: input.remarks ?? null,
    ...(signPath
      ? { in_file_name: signPath, out_file_name: signPath, sign_url: dir }
      : {}),
    updated_by: actorId ? BigInt(actorId) : undefined,
    updated_at: new Date(),
  });

  await persistDaySalary(input.teacher_id, input.date, actorId);
  return { ok: true, id: input.id };
}

export async function storePayrollDay(
  input: StorePayrollInput,
  actorId: number | null,
  sign: Uploadable,
): Promise<StorePayrollResult> {
  const intimeStr = combine(input.date, input.intime);
  if (!intimeStr)
    return { ok: false, error: "In-time is invalid.", field: "intime" };
  const outtimeStr = combine(input.date, input.outtime);

  // Out-time must be later than in-time (both share the same date prefix → string compare ok).
  if (outtimeStr && outtimeStr < intimeStr) {
    return {
      ok: false,
      error: "Out-time must be greater than in-time.",
      field: "outtime",
    };
  }

  // Overlap guard against the teacher's existing punches for the day (legacy loop).
  const inMin = parseTimeToMinutes(input.intime);
  const outMin = parseTimeToMinutes(input.outtime);
  const incomingOut = outMin ?? inMin ?? 0;
  const existing = await repo.teacherDayPunches(input.teacher_id, input.date);
  for (const e of existing) {
    const eIn = clockMinutes(e.intime);
    if (eIn == null) continue;
    const eOut = clockMinutes(e.outtime) ?? eIn;
    if ((inMin ?? 0) < eOut && incomingOut > eIn) {
      return {
        ok: false,
        error: "Time range overlaps with an existing attendance record.",
        field: "intime",
      };
    }
  }

  const teacher = await repo.teacherForStore(input.teacher_id);
  if (!teacher) {
    return {
      ok: false,
      error: "We could not find that staff member. It may have been removed.",
      field: "teacher_id",
    };
  }

  const dir = `attendance/${input.date}`;
  const signPath = (await saveUpload(sign, dir)).path;
  const now = new Date();
  const totaltime = outtimeStr
    ? String(minutesBetween(intimeStr, outtimeStr))
    : "0";

  const id = await repo.createTeacherAttendance({
    teacher_id: input.teacher_id,
    user_id: actorId ? BigInt(actorId) : undefined,
    // The assignment, not `teachers.shift_id` — that column is null for
    // everybody, so every punch was being written without a shift.
    shift_id:
      (await teacherRepo.shiftIdForTeacherOn(
        input.teacher_id,
        dateAt(input.date),
      )) ??
      teacher.shift_id ??
      undefined,
    date: dateAt(input.date),
    type: ATTENDANCE_TYPE.TEACHER,
    status: 1,
    intime: intimeStr,
    outtime: outtimeStr ?? undefined,
    totaltime,
    in_file_name: signPath,
    out_file_name: signPath,
    sign_url: dir,
    leaveType: input.leavetype ?? undefined,
    remarks: input.remarks ?? undefined,
    created_by: actorId ? BigInt(actorId) : undefined,
    created_at: now,
    updated_at: now,
  });

  await persistDaySalary(input.teacher_id, input.date, actorId);

  await logActivity({
    actorId,
    model: "Attendance",
    modelId: id,
    action: "created",
    changes: { teacher_id: input.teacher_id, date: input.date },
  });

  return { ok: true, id };
}

/** Minutes-since-midnight of a stored `intime`/`outtime` datetime string, or null. */
function clockMinutes(value: string | null | undefined): number | null {
  if (!value) return null;
  const normalized = value.includes("T") ? value : value.replace(" ", "T");
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d.getHours() * 60 + d.getMinutes();
}
