import "server-only";

/**
 * Dashboard aggregation (CLAUDE.md §9a + legacy `DashboardController@index`). Pulls counts and
 * widgets from already-migrated modules in parallel and shapes them into a JSON-safe DTO.
 *
 * A plain TEACHER (role 2) sees their room-scoped kids for the kid-based metrics (Total Students,
 * Parents, Media, Today Attendance, weekly + sign-ins), matching the legacy `DashboardController`
 * teacher branch; School Admin / Admin see the whole school.
 */
import { eachDayOfInterval, format, startOfMonth } from "date-fns";

import { ROLE } from "@/config/constants";
import { uploadUrl } from "@/lib/format";
import { iso } from "@/lib/serialize";
import { getCurrentUser } from "@/server/auth/session";
import { kidScopeFor, levelsFor } from "@/server/rbac/access";
import * as repo from "@/server/repositories/dashboard.repository";
import { nowInAttendanceTz } from "@/features/attendance/clock";
import {
  ownAttendanceDays,
  teacherAttendanceSummary,
} from "@/features/attendance/services/attendance.service";
import { statusLabel } from "@/features/attendance/status";
import { INCIDENT_STATUS_LABEL } from "@/features/incidents/types";
import { formatPostMediaUrl } from "@/features/media/services/media.service";
import { ACCESS, reaches, type AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

import { myAttendanceMonth } from "../lib/my-month";
import type { DashboardData } from "../types";

/**
 * @param viewer The user the dashboard is being built for. Omit it (the web dashboard does)
 * and the viewer is read from the session cookie. The mobile API passes its Bearer-token
 * user explicitly, because `getCurrentUser()` only ever reads the web session cookie and
 * would resolve to `null` for a Bearer-authenticated request.
 */
export async function getDashboardData(
  viewer?: AuthUser | null,
): Promise<DashboardData> {
  const now = new Date();
  /*
   * The school's day, not the server's.
   *
   * A drop-off is filed on the school's clock, and this counted them on the
   * machine's: from eight in the evening in New York — midnight UTC — the
   * dashboard was already asking about tomorrow, so an afternoon's attendance
   * showed as nobody present at all.
   */
  const today = nowInAttendanceTz(now).date;
  /* Current calendar month, 1st → today, read on the school's clock for the
     same reason the day is: a bar has to line up with the day it belongs to. */
  const days = eachDayOfInterval({
    start: startOfMonth(new Date(`${today}T00:00:00`)),
    end: new Date(`${today}T00:00:00`),
  }).map((d) => format(d, "yyyy-MM-dd"));

  // Teacher room-scope for the kid-based metrics (undefined ⇒ whole school for admins).
  // `viewer === undefined` means "not supplied" — fall back to the cookie session.
  // An explicit `null` is honoured as "no viewer".
  const user = viewer === undefined ? await getCurrentUser() : viewer;
  /*
   * Staff under a written role see the dashboard of the children their role
   * reaches on it: the school's, as the office does, when it reaches every
   * student; otherwise a teacher's, narrowed to those children.
   */
  const writtenReach =
    user?.role === ROLE.CUSTOM
      ? await kidScopeFor(user, "dashboard")
      : undefined;
  const isTeacher =
    user?.role === ROLE.TEACHER ||
    (user?.role === ROLE.CUSTOM && writtenReach !== undefined);
  const kidScope =
    user?.role === ROLE.CUSTOM
      ? writtenReach
      : isTeacher
        ? await repo.teacherRoomKidIds(user!.id)
        : undefined;

  /*
   * A written role sees only the queues its modules reach.
   *
   * The approval queue is the work of deciding, so a type shows to whoever may
   * approve it — or, for a role narrowed to some children, to whoever may write
   * it, since they then see only their own. Incidents need reading. Built-in
   * roles keep their own rules: every flag is true.
   */
  const levels = user?.role === ROLE.CUSTOM ? await levelsFor(user) : undefined;
  const queueLevel = isTeacher ? ACCESS.WRITE : ACCESS.ADMIN;
  const approvesAll = levels
    ? reaches(levels.daily_activity ?? ACCESS.NONE, queueLevel)
    : true;
  const sees = (module: string, needed: AccessLevel) =>
    !levels || reaches(levels[module] ?? ACCESS.NONE, needed);
  /* The queues are Daily activity's: its "View all" links open its pages, so
     No access there hides them here too, whatever Notes or Media allow. */
  const seesQueues = sees("daily_activity", ACCESS.READ);
  const showNotes = seesQueues && (approvesAll || sees("notes", queueLevel));
  const showMedia = seesQueues && (approvesAll || sees("media", queueLevel));
  const showIncidents = sees("incidents", ACCESS.READ);
  const showAttendance = sees("student_attendance", ACCESS.READ);

  const [totalStudents, expectedToday] = await Promise.all([
    repo.activeStudentCount(kidScope),
    /* Today's register is the children due in today, not the whole roll. */
    repo.scheduledStudentCount(today, kidScope),
  ]);
  const [
    activeStaff,
    activeParents,
    totalMedia,
    totalNotes,
    totalIncidents,
    totalSkills,
    totalGoals,
    goalPending,
    att,
    monthly,
    signIns,
    pendingNotes,
    pendingMedia,
    pendingProfile,
    approvals,
    staffSummary,
    recentIncidents,
    upcomingEvents,
  ] = await Promise.all([
    repo.activeStaffCount(),
    repo.activeParentCount(kidScope),
    repo.totalMediaCount(kidScope),
    repo.totalNotesCount(kidScope),
    repo.totalIncidentsCount(kidScope),
    repo.totalSkillsCount(),
    repo.totalGoalsCount(),
    repo.goalPendingCount(),
    repo.attendanceToday(today, kidScope),
    repo.dailyAttendance(days, kidScope),
    repo.todaySignIns(today, 12, kidScope),
    repo.pendingNotesCount(),
    repo.pendingMediaCount(),
    repo.pendingProfileRequestCount(),
    repo.recentPendingApprovals(
      8,
      isTeacher ? { userId: user!.id, kidIds: kidScope ?? [] } : undefined,
    ),
    /*
     * Staff attendance reads its own summary.
     *
     * The staff card asks the same question of the month that the students'
     * card does, and the answer already exists behind `/attendance/teacher-
     * summary` — the phone's staff card is drawn from it. Calling the service
     * here keeps one definition of "who was in".
     */
    teacherAttendanceSummary({ from: days[0]!, to: today }),
    // A teacher also sees what they wrote themselves, whatever its standing.
    repo.recentIncidents(
      5,
      isTeacher,
      kidScope,
      isTeacher ? user.id : undefined,
    ),
    repo.upcomingEvents(5, today),
  ]);

  // A teacher's card is their own month — see `myAttendanceMonth`.
  const own =
    (isTeacher || !sees("staff_attendance", ACCESS.READ)) && user
      ? await ownAttendanceDays(user, days[0]!, today)
      : null;

  const shownApprovals = approvals.filter((a) =>
    a.type === "media" ? showMedia : showNotes,
  );
  /* Signed the way the media wall signs them: the bucket is private, so a bare
     path showed a broken image here while the wall showed the photograph. */
  const approvalMedia = await Promise.all(
    shownApprovals.map((a) =>
      a.type === "media" ? formatPostMediaUrl(a.media_url, a.media_name) : null,
    ),
  );
  const shownIncidents = showIncidents ? recentIncidents : [];
  const shownPendingNotes = showNotes ? pendingNotes : 0;
  const shownPendingMedia = showMedia ? pendingMedia : 0;
  // A profile change is decided on the student's record.
  const shownPendingProfile = sees("students", ACCESS.ADMIN)
    ? pendingProfile
    : 0;

  /* The day's register is Attendance's; without it every count reads zero. */
  if (!showAttendance) {
    att.present = 0;
    att.absent = 0;
    att.late = 0;
  }
  const presentPct =
    expectedToday > 0
      ? Math.min(Math.round((att.present / expectedToday) * 100), 100)
      : 0;

  return {
    metrics: {
      totalStudents,
      expectedToday,
      presentToday: att.present,
      presentPct,
      absentToday: att.absent,
      lateToday: att.late,
      activeStaff,
      activeParents,
      totalMedia: sees("media", ACCESS.READ) ? totalMedia : 0,
      totalNotes: sees("notes", ACCESS.READ) ? totalNotes : 0,
      totalIncidents: showIncidents ? totalIncidents : 0,
      totalSkills,
      totalGoals,
      goalPending,
      pendingNotes: shownPendingNotes,
      pendingMedia: shownPendingMedia,
      pendingProfile: shownPendingProfile,
      pendingTotal: shownPendingNotes + shownPendingMedia + shownPendingProfile,
    },
    monthly: monthly.map((w) => {
      const d = new Date(`${w.date}T00:00:00`);
      return {
        date: w.date,
        label: format(d, "d"),
        full: format(d, "MMM d"),
        present: showAttendance ? w.present : 0,
        // Students marked absent that day, the same as "absent today".
        absent: showAttendance ? w.absent : 0,
      };
    }),
    staff: own
      ? {
          total: 1,
          presentToday: own.days.has(today) ? 1 : 0,
          ...((month) => ({
            monthly: month.monthly,
            mine: { present: month.present, missed: month.missed },
          }))(myAttendanceMonth(days, own.days, own.joined, own.workDays)),
        }
      : {
          /* Who is due in today — a part-timer's day off is not "not in". */
          total: staffSummary.scheduled_today,
          presentToday: staffSummary.present_today,
          offToday: Math.max(
            staffSummary.total_staff - staffSummary.scheduled_today,
            0,
          ),
          monthly: staffSummary.daily.map((day) => {
            const d = new Date(`${day.date}T00:00:00`);
            return {
              date: day.date,
              label: format(d, "d"),
              full: format(d, "MMM d"),
              present: day.present,
              // Staff absence is never written down — a day is read against who
              // was due in that day, exactly as the phone's card reads it.
              absent: Math.max(day.scheduled - day.present, 0),
            };
          }),
        },
    signIns: (showAttendance ? signIns : []).map((s) => ({
      kid_id: s.kid_id,
      name: s.name,
      image_url: uploadUrl(s.image),
      status: s.status,
      status_label: statusLabel(s.status),
      in_time: s.intime,
      out_time: s.outtime,
    })),
    approvals: shownApprovals.map((a, index) => ({
      id: a.id,
      type: a.type,
      title: a.title,
      description: a.description,
      student: a.student,
      by: a.by,
      media_url: approvalMedia[index] ?? null,
      attachment_url: a.type === "note" ? uploadUrl(a.file_name) : null,
      created_at: iso(a.created_at),
    })),
    incidents: shownIncidents.map((inc) => ({
      id: Number(inc.id),
      nature_of_injury: inc.nature_of_injury,
      incident_date: inc.incident_date
        ? format(inc.incident_date, "yyyy-MM-dd")
        : null,
      incident_time: inc.incident_time
        ? inc.incident_time.toISOString().slice(11, 19)
        : null,
      status: inc.status ?? 0,
      status_label: INCIDENT_STATUS_LABEL[inc.status ?? 0] ?? "Pending",
      student_names: inc.student_names,
    })),
    upcomingEvents: upcomingEvents.map((evt) => ({
      id: Number(evt.id),
      title: evt.title,
      description: evt.description,
      date: evt.date ? format(evt.date, "yyyy-MM-dd") : null,
      from_time: evt.from_time,
      to_time: evt.to_time,
    })),
    isTeacher,
  };
}
