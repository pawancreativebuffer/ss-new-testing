import "server-only";

/**
 * Incidents business logic — orchestrates the repository, signature/photo storage, audit
 * log, and the 3-party e-signature state machine. Reproduces the legacy `IncidentController`
 * + `Api/IncidentController` (CLAUDE.md §4, §8; PHASE_5_PLAN §5b).
 *
 * status: 0 = Pending, 1 = Approved, 2 = Rejected. Teacher list scoping (approved incidents
 * whose students sit in the teacher's rooms) is applied here; signatures live under one
 * directory `storage/incidents/{id}/` referenced by `sign_url`.
 *
 * FCM push delivers via the shared `notify()` (in-app row + device push) and the incident-report
 * PDF renders via the shared jsPDF infra (`exportIncidentReport`) — both Phase 9.
 */
import { OFFICE_ROLES, ROLE, type Role } from "@/config/constants";
import { uploadUrl } from "@/lib/format";
import { dateOnly, iso } from "@/lib/serialize";
import { logActivity } from "@/server/audit";
import { auditDiff, namedChange } from "@/server/audit/diff";
import { ApiError } from "@/server/http";
import { can, kidScopeFor } from "@/server/rbac/access";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as repo from "@/server/repositories/incidents.repository";
import * as recipients from "@/server/repositories/recipients.repository";
import {
  deleteUpload,
  joinStoredPath,
  resolveMediaUrl,
  saveUpload,
  type Uploadable,
} from "@/server/storage";
import {
  SCREEN,
  screenData,
} from "@/features/notifications/lib/notification-screens";
import { notify } from "@/features/notifications/services/notifications.service";
import type { Prisma } from "@/generated/prisma/client";
import type { AuthUser } from "@/types";

import { mayEditIncident, needsOwnKidIds } from "../lib/incident-access";
import type {
  IncidentApiListQuery,
  IncidentCreateInput,
  IncidentListQuery,
  IncidentUpdateInput,
} from "../schemas";
import {
  INCIDENT_STATUS_LABEL,
  type IncidentDetail,
  type IncidentListItem,
} from "../types";

const clean = (v: string | null | undefined): string | null => {
  const t = (v ?? "").trim();
  return t === "" ? null : t;
};
const toDate = (v: string | null | undefined): Date | null => {
  const t = clean(v);
  return t ? new Date(t) : null;
};

/** Parse an `HH:mm` / `HH:mm:ss` string into a `@db.Time(0)` Date (1970 epoch). */
function toTime(v: string | null | undefined): Date | null {
  const t = clean(v);
  if (!t) return null;
  const parts = t.split(":");
  const h = Number(parts[0] ?? 0);
  const m = Number(parts[1] ?? 0);
  const s = Number(parts[2] ?? 0);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return new Date(Date.UTC(1970, 0, 1, h, m, s));
}

/** `@db.Time(0)` Date → `HH:mm:ss` string for the DTO. */
function timeString(v: Date | null | undefined): string | null {
  if (!v) return null;
  return v.toISOString().slice(11, 19);
}

type IncidentRow = NonNullable<Awaited<ReturnType<typeof repo.findIncident>>>;

const isTeacher = (user: AuthUser) => (user.role as Role) === ROLE.TEACHER;

/* --------------------------- staff under a written role --------------------------- */

const INCIDENTS = "incidents";

/**
 * A written role's reach on Incidents: whether it decides as the office does
 * (Admin), and which children it reaches (`undefined` is every child).
 */
async function writtenRoleReach(
  user: AuthUser,
): Promise<{ decides: boolean; scope: number[] | undefined }> {
  return {
    decides: await can(user, INCIDENTS, "admin"),
    scope: await kidScopeFor(user, INCIDENTS),
  };
}

function reaches(scope: number[] | undefined, studentIds: number[]): boolean {
  return scope === undefined || studentIds.some((id) => scope.includes(id));
}

/**
 * Whether a written role decides this report as the office does: Admin on
 * Incidents, about a child within its reach.
 */
async function writtenRoleDecides(
  user: AuthUser,
  incidentId: number,
): Promise<boolean> {
  if (user.role !== ROLE.CUSTOM) return false;
  const { decides, scope } = await writtenRoleReach(user);
  if (!decides) return false;
  return reaches(scope, await repo.studentIdsForIncident(incidentId));
}
const isSchoolAdmin = (user: AuthUser) =>
  (user.role as Role) === ROLE.SCHOOL_ADMIN;

/* ----------------------------------- reads ----------------------------------- */

/**
 * The list, for the web — the same rule the app is answered by.
 *
 * A teacher reads the approved reports about the children in their rooms, plus
 * everything they filed themselves whatever state it is in: the web forced
 * `status = 1` on them, so a teacher's own report vanished the moment they sent
 * it and the two products disagreed about the same list. The office sees all.
 */
export async function listIncidents(
  query: IncidentListQuery,
  user: AuthUser,
): Promise<PageResult<IncidentListItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const filters: repo.IncidentListFilters = {
    search: query.search,
    studentId: query.student_id,
    status: query.status,
    startDate: query.start_date,
    endDate: query.end_date,
  };

  if (isTeacher(user)) {
    filters.studentIds = await repo.kidIdsInTeacherRooms(user.id);
    filters.mine = {
      teacherId: await repo.teacherIdForUser(user.id),
      userId: user.id,
    };
  } else if (user.role === ROLE.CUSTOM) {
    /* Admin reads every report about the children it reaches, at any status;
       anything less reads as a teacher does — approved reports about those
       children, and its own at any status. */
    const { decides, scope } = await writtenRoleReach(user);
    if (decides) {
      if (scope !== undefined) filters.studentIds = scope;
    } else {
      filters.studentIds = scope ?? (await repo.allKidIds());
      filters.mine = {
        teacherId: await repo.teacherIdForUser(user.id),
        userId: user.id,
      };
    }
  }

  const { rows, total } = await repo.listIncidents(filters, page, {
    sortBy: query.sortBy,
    sortDir: query.sortDir,
  });
  const items = await toListItems(rows);
  return pageResult(items, total, page);
}

/** All incidents involving one student (the student-profile Incidents tab). */
export async function listIncidentsForStudent(
  kidId: number,
): Promise<IncidentListItem[]> {
  const { rows } = await repo.listIncidents(
    { studentId: kidId },
    { page: 1, pageSize: 1000 },
    { sortBy: "incident_date", sortDir: "desc" },
  );
  return toListItems(rows);
}

/**
 * API list (mobile). TEACHER ⇒ approved-in-their-rooms; PARENT ⇒ approved for their children;
 * SCHOOL_ADMIN/ADMIN ⇒ all. Supports `start_date`/`end_date`/`student_id` filters.
 */
export async function listIncidentsApi(
  query: IncidentApiListQuery,
  user: AuthUser,
): Promise<IncidentListItem[]> {
  const filters: repo.IncidentListFilters = {
    search: query.search,
    startDate: clean(query.start_date) ?? undefined,
    endDate: clean(query.end_date) ?? undefined,
    studentId: query.student_id,
    // The office's own filter; overruled below for anyone who may only see
    // approved reports in the first place.
    status: query.status,
  };

  if (isTeacher(user)) {
    /*
     * Approved in their rooms, plus whatever they filed themselves.
     *
     * Legacy forced `status = 1` here, so a teacher's own report vanished the
     * moment they sent it and only reappeared once the office approved it —
     * with no way to tell whether it had been filed at all. The room half is
     * still approved-only; `mine` adds their own reports at any state, and the
     * caller's own status filter (Pending / Approved / Rejected) still applies
     * to both halves.
     */
    filters.studentIds = await repo.kidIdsInTeacherRooms(user.id);
    filters.mine = {
      teacherId: await repo.teacherIdForUser(user.id),
      userId: user.id,
    };
  } else if ((user.role as Role) === ROLE.PARENT) {
    filters.status = 1;
    filters.studentIds = await repo.kidIdsForParent(user.id);
  } else if (user.role === ROLE.CUSTOM) {
    /* As the web list reads a written role: Admin reads every report about
       the children it reaches; anything less reads as a teacher does. */
    const { decides, scope } = await writtenRoleReach(user);
    if (decides) {
      if (scope !== undefined) filters.studentIds = scope;
    } else {
      filters.studentIds = scope ?? (await repo.allKidIds());
      filters.mine = {
        teacherId: await repo.teacherIdForUser(user.id),
        userId: user.id,
      };
    }
  }

  const { rows } = await repo.listIncidents(filters, {
    page: query.page,
    pageSize: query.pageSize,
  });
  return toListItems(rows);
}

async function toListItems(rows: IncidentRow[]): Promise<IncidentListItem[]> {
  const teacherMap = await repo.teacherNames(
    rows.map((r) => Number(r.teacher_id)),
  );
  return rows.map((r) => ({
    id: Number(r.id),
    nature_of_injury: r.nature_of_injury,
    teacher_id: Number(r.teacher_id),
    teacher_name: teacherMap.get(Number(r.teacher_id)) ?? null,
    first_aid_administered: r.first_aid_administered,
    incident_date: dateOnly(r.incident_date),
    incident_time: timeString(r.incident_time),
    status: r.status ?? 0,
    status_label: INCIDENT_STATUS_LABEL[r.status ?? 0] ?? "Pending",
  }));
}

/**
 * May this person read this report?
 *
 * The same reach their list has, asked one report at a time: the office reads
 * every report, a teacher one they wrote or one about a child in their rooms,
 * a family an approved report about their own child. Anyone else is refused.
 */
export async function canReadIncident(
  incident: IncidentDetail,
  user: AuthUser,
): Promise<boolean> {
  const role = user.role as Role;
  if (role === ROLE.SCHOOL_ADMIN) return true;

  const studentIds = incident.students.map((s) => s.id);

  if (isTeacher(user)) {
    /* The report names them as the staff present — theirs, at any status. */
    const teacherId = await repo.teacherIdForUser(user.id);
    if (teacherId != null && Number(incident.teacher_id) === teacherId)
      return true;
    if (incident.status !== 1) return false;
    const mine = await repo.kidIdsInTeacherRooms(user.id);
    return studentIds.some((id) => mine.includes(id));
  }

  if (role === ROLE.PARENT) {
    if (incident.status !== 1) return false;
    const mine = await repo.kidIdsForParent(user.id);
    return studentIds.some((id) => mine.includes(id));
  }

  /* A written role: Admin reads any report about its children; otherwise a
     report naming it, or an approved one about its children. */
  if (role === ROLE.CUSTOM) {
    const { decides, scope } = await writtenRoleReach(user);
    if (decides) return reaches(scope, studentIds);
    const teacherId = await repo.teacherIdForUser(user.id);
    if (teacherId != null && Number(incident.teacher_id) === teacherId)
      return true;
    return incident.status === 1 && reaches(scope, studentIds);
  }

  return false;
}

/**
 * May this person change this report, or sign the staff line on it?
 *
 * A separate question from `canReadIncident` on purpose — see the note in
 * `../lib/incident-access`. Reading a report somebody else filed waits for the
 * office to approve it, because an unreviewed report is not school news; but a
 * report is started at the gate and finished later, so the staff around the
 * child have to be able to correct it and sign it while it is still pending.
 *
 * This resolves what the rule needs and nothing more: the office is answered
 * before a single query runs, and only a teacher's own roster is read.
 */
export async function canEditIncident(
  id: number,
  user: AuthUser,
): Promise<boolean> {
  const role = user.role as Role;
  /* A written role changes a report naming it, or one about a child within
     its reach — as a teacher does their rooms'. */
  if (role === ROLE.CUSTOM) {
    const existing = await repo.findIncident(id);
    if (!existing) return false;
    const [teacherId, studentIds, { scope }] = await Promise.all([
      repo.teacherIdForUser(user.id),
      repo.studentIdsForIncident(id),
      writtenRoleReach(user),
    ]);
    if (teacherId != null && Number(existing.teacher_id) === teacherId) {
      return true;
    }
    return reaches(scope, studentIds);
  }
  if (!needsOwnKidIds(role)) {
    return mayEditIncident({ role }, { teacherId: null, studentIds: [] });
  }

  const existing = await repo.findIncident(id);
  if (!existing) return false;

  const [teacherId, ownKidIds, studentIds] = await Promise.all([
    repo.teacherIdForUser(user.id),
    repo.kidIdsInTeacherRooms(user.id),
    repo.studentIdsForIncident(id),
  ]);
  return mayEditIncident(
    { role, teacherId, ownKidIds },
    { teacherId: Number(existing.teacher_id), studentIds },
  );
}

export async function getIncident(id: number): Promise<IncidentDetail | null> {
  const row = await repo.findIncident(id);
  if (!row) return null;

  const studentIds = await repo.studentIdsForIncident(id);
  const [teacherMap, kidMap] = await Promise.all([
    repo.teacherNames([Number(row.teacher_id)]),
    repo.kidNames(studentIds),
  ]);

  return mapDetail(row, studentIds, teacherMap, kidMap);
}

/**
 * Where a signature is stored. Older rows keep only the file name, with its
 * folder in `sign_url`; newer ones keep the whole path. The report and the
 * detail both read through here — the report used to take the bare name, found
 * nothing at it, and printed every older signature as a blank line.
 */
function incidentSignPath(
  signUrl: string | null | undefined,
  fileName: string | null | undefined,
): string | null {
  if (!fileName) return null;
  if (fileName.startsWith("http") || fileName.startsWith("/")) return fileName;
  return joinStoredPath(signUrl, fileName, "storage/incidents");
}

/** Where the incident photo is stored — a bare name lives in the incident folder. */
function incidentPicPath(pic: string | null | undefined): string | null {
  if (!pic) return null;
  if (pic.startsWith("http") || pic.startsWith("/")) return pic;
  return pic.startsWith("storage/") ? pic : `storage/images/incident/${pic}`;
}

async function resolveIncidentSignUrl(
  signUrl: string | null | undefined,
  fileName: string | null | undefined,
): Promise<string | null> {
  const path = incidentSignPath(signUrl, fileName);
  if (!path) return null;
  if (path.startsWith("http") || path.startsWith("/")) return path;
  const signed = await resolveMediaUrl(path, {
    category: "incidents",
    expiresIn: 3600,
  });
  return signed ?? uploadUrl(path);
}

async function resolveIncidentPicUrl(
  pic: string | null | undefined,
): Promise<string | null> {
  const path = incidentPicPath(pic);
  if (!path) return null;
  if (path.startsWith("http") || path.startsWith("/")) return path;
  const signed = await resolveMediaUrl(path, {
    category: "images",
    expiresIn: 3600,
  });
  return signed ?? uploadUrl(path);
}

async function mapDetail(
  row: IncidentRow,
  studentIds: number[],
  teacherMap: Map<number, string | null>,
  kidMap: Map<number, string | null>,
): Promise<IncidentDetail> {
  const [picUrl, adminSignUrl, teacherSignUrl, parentSignUrl] =
    await Promise.all([
      resolveIncidentPicUrl(row.incident_pic),
      resolveIncidentSignUrl(row.sign_url, row.admin_sign_file),
      resolveIncidentSignUrl(row.sign_url, row.teacher_sign_file),
      resolveIncidentSignUrl(row.sign_url, row.parent_sign_file),
    ]);

  return {
    id: Number(row.id),
    teacher_id: Number(row.teacher_id),
    teacher_name: teacherMap.get(Number(row.teacher_id)) ?? null,
    nature_of_injury: row.nature_of_injury,
    first_aid_administered: row.first_aid_administered,
    parent_notified: row.parent_notified,
    incident_date: dateOnly(row.incident_date),
    incident_time: timeString(row.incident_time),
    note: row.note,
    staff_only: row.staff_only,
    incident_pic: row.incident_pic,
    incident_pic_url: picUrl,
    sign_url: row.sign_url,
    admin_sign_file: row.admin_sign_file,
    admin_sign_url: adminSignUrl,
    teacher_sign_file: row.teacher_sign_file,
    teacher_sign_url: teacherSignUrl,
    parent_sign_file: row.parent_sign_file,
    parent_sign_url: parentSignUrl,
    status: row.status ?? 0,
    status_label: INCIDENT_STATUS_LABEL[row.status ?? 0] ?? "Pending",
    rejection_reason: row.rejection_reason,
    students: studentIds.map((sid) => ({
      id: sid,
      name: kidMap.get(sid) ?? null,
    })),
    student_ids: studentIds,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  };
}

/**
 * Student + teacher option lists for the create/edit form.
 *
 * When a report is being edited, the children already named on it are added to
 * the list even if they have since left the school. The picker only offers
 * enrolled children, so a report about a child who has left opened with its own
 * student missing — nothing selected, and saving then dropped them from the
 * report altogether.
 */
/**
 * The pickers on the incident form and the list's filters.
 *
 * A written role is offered the children its Incidents screen reaches — the
 * save turns any other child away, so listing them only handed out names.
 * The built-in roles are offered every child, as before.
 */
export async function incidentFormOptions(
  incidentId?: number,
  user?: AuthUser | null,
) {
  const [allStudents, teachers, scope] = await Promise.all([
    repo.kidOptions(),
    repo.teacherOptions(),
    user?.role === ROLE.CUSTOM
      ? kidScopeFor(user, INCIDENTS)
      : Promise.resolve(undefined),
  ]);
  const students =
    scope === undefined
      ? allStudents
      : allStudents.filter((option) => scope.includes(Number(option.value)));
  if (incidentId == null) return { students, teachers };

  const onReport = await repo.studentIdsForIncident(incidentId);
  const known = new Set(students.map((option) => option.value));
  const missing = onReport.filter((id) => !known.has(String(id)));
  if (missing.length === 0) return { students, teachers };

  const names = await repo.kidNames(missing);
  return {
    students: [
      ...students,
      ...missing.map((id) => ({
        value: String(id),
        // Said plainly, so nobody wonders why this name is not in the list.
        label: `${names.get(id) ?? `#${id}`} (no longer enrolled)`,
      })),
    ],
    teachers,
  };
}

/* ----------------------------------- writes ---------------------------------- */

/** What a member of staff is told about a report that is not theirs to change. */
const NOT_YOUR_REPORT =
  "This report is open to the office and to the student's own teachers.";

export interface CreateResult {
  ok: boolean;
  id?: number;
  error?: string;
  fieldErrors?: Record<string, string[]>;
}

/**
 * Create an incident. `teacherIdRequired` mirrors the surface difference: the API requires
 * `teacher_id` regardless of role; on the web a teacher may omit it (falls back to their own
 * teacher id resolved from `users` → `teachers.user_id`). `created_by = actor`.
 */
export async function createIncident(
  input: IncidentCreateInput,
  user: AuthUser,
  files: { incidentPic?: Uploadable | null; teacherSign?: Uploadable | null },
  teacherIdRequired: boolean,
): Promise<CreateResult> {
  /*
   * Nobody files a report without signing it.
   *
   * A report says a child was hurt and names who was there; the signature is
   * what makes it somebody's statement rather than an anonymous note. It was
   * optional, and a report with no name against it is one nobody can be asked
   * about later.
   *
   * The same for whoever writes it — a teacher at the gate or the office at a
   * desk. Checked here rather than in either client, because it is the rule and
   * not the form: an old build, or a request made by hand, must not get past it.
   */
  if (!files.teacherSign) {
    return {
      ok: false,
      fieldErrors: { teacher_sign_file: ["A signature is required."] },
    };
  }

  // Validate students exist (legacy `student_id.* exists:kids,id`).
  const valid = await repo.validKidIds(input.student_id);
  const missing = input.student_id.filter((s) => !valid.has(s));
  if (missing.length > 0) {
    return {
      ok: false,
      fieldErrors: { student_id: ["Choose a student from the list."] },
    };
  }
  /* A written role reports on the children its role reaches. */
  if (user.role === ROLE.CUSTOM) {
    const { scope } = await writtenRoleReach(user);
    if (
      scope !== undefined &&
      input.student_id.some((s) => !scope.includes(s))
    ) {
      return {
        ok: false,
        fieldErrors: {
          student_id: ["Choose students within your role's reach."],
        },
      };
    }
  }

  // Resolve teacher_id.
  let teacherId = input.teacher_id ?? null;
  if (teacherId == null) {
    if (teacherIdRequired || isSchoolAdmin(user)) {
      return {
        ok: false,
        fieldErrors: { teacher_id: ["The staff field is required."] },
      };
    }
    // Teacher self — resolve their teacher row from their user id.
    teacherId = await repo.teacherIdForUser(user.id);
    if (teacherId == null) {
      return {
        ok: false,
        fieldErrors: { teacher_id: ["The staff field is required."] },
      };
    }
  } else if (!(await repo.teacherExists(teacherId))) {
    return {
      ok: false,
      fieldErrors: { teacher_id: ["Choose a staff member from the list."] },
    };
  }

  let incidentPicPath: string | null = null;
  if (files.incidentPic) {
    const stored = await saveUpload(files.incidentPic, "images/incident");
    incidentPicPath = stored.path;
  }

  const id = await repo.createIncident({
    teacher_id: BigInt(teacherId),
    nature_of_injury: input.nature_of_injury?.trim() ?? "",
    first_aid_administered: clean(input.first_aid_administered),
    parent_notified: clean(input.parent_notified),
    incident_date: toDate(input.incident_date),
    incident_time: toTime(input.incident_time),
    note: clean(input.note),
    staff_only: input.staff_only ?? false,
    incident_pic: incidentPicPath,
    status: 0,
    created_by: BigInt(user.id),
    // The column has no database default: left unset, every report filed from
    // the app landed with a NULL date, which no date filter can ever match.
    created_at: new Date(),
    updated_at: new Date(),
  });

  await repo.syncStudents(id, input.student_id);

  /*
   * The signature taken while the report is written goes on the writer's own
   * line — the staff line for staff, the office's for the office.
   *
   * It used to land on the staff line whatever the writer's role, which is what
   * the legacy controller did. On a phone that reads as a lie: an admin drew
   * their name, saw it appear against a teacher who had not touched the report,
   * and their own line still saying "not signed". Approving is still a separate
   * act — it writes this same line again, deliberately, when the report is let
   * through.
   */
  if (files.teacherSign) {
    const stored = await saveUpload(files.teacherSign, `incidents/${id}`);
    const office = isSchoolAdmin(user);
    await repo.updateIncident(id, {
      sign_url: `incidents/${id}`,
      ...(office
        ? { admin_sign_file: stored.path }
        : { teacher_sign_file: stored.path }),
      updated_by: BigInt(user.id),
    });
  }

  await logActivity({
    actorId: user.id,
    model: "Incident",
    modelId: id,
    action: "created",
  });

  /*
   * The office is told a report has come in.
   *
   * This used to look up the child's second parents and return when there were
   * none — a guard on the family, in front of a notification addressed to the
   * school's admins. The two have nothing to do with each other, and most
   * children have no second-parent row, so for most of the school a teacher
   * filing an incident told the office nothing at all: the approval queue was
   * the only trace it had happened.
   *
   * One notification for the report, naming every child in it. A report about
   * three children is one thing that happened, and three identical pushes a
   * second apart is how an admin learns to swipe them away.
   */
  try {
    const [admins, names] = await Promise.all([
      recipients.schoolAdminUserIds(),
      repo.kidNames(input.student_id),
    ]);
    if (admins.length > 0) {
      const involved = input.student_id
        .map((kidId) => names.get(kidId) ?? "a student")
        .join(", ");
      await notify({
        receiverUserIds: admins,
        title: "New Incident Reported",
        body: `An incident involving ${involved} has been reported.`,
        studentId: input.student_id[0] ?? null,
        data: screenData(SCREEN.incidents(id)),
        senderUserId: user.id,
      });
    }
  } catch (err) {
    console.error("[incidents] notify failed", err);
  }

  return { ok: true, id };
}

export interface UpdateResult {
  ok: boolean;
  error?: string;
  status?: number;
  fieldErrors?: Record<string, string[]>;
}

/**
 * Update an incident. Only provided fields are written (null/empty filtered). The legacy rule
 * `status==2 ⇒ rejection_reason required` returns 422; `status!=2` clears `rejection_reason`.
 * Replaces `incident_pic` (deleting the old). Syncs students when provided. Optional
 * admin/parent/teacher signature files (API parity).
 */
export async function updateIncident(
  input: IncidentUpdateInput,
  user: AuthUser,
  files: {
    incidentPic?: Uploadable | null;
    adminSign?: Uploadable | null;
    parentSign?: Uploadable | null;
    teacherSign?: Uploadable | null;
  },
): Promise<UpdateResult> {
  const existing = await repo.findIncident(input.id);
  if (!existing)
    return {
      ok: false,
      error: "We could not find that report. It may have been removed.",
      status: 404,
    };

  /*
   * A report is the staff's around the child it is about.
   *
   * Both doors — the portal action and `/api/incidents/update` — asked only for
   * a school role, so any teacher could rewrite any report in the school by id:
   * move it onto another child, change what it says happened. The office is
   * unaffected; a teacher is held to the reports they are named on and the
   * children of their own rooms, which is the list they are shown anyway.
   */
  if (!(await canEditIncident(input.id, user))) {
    return {
      ok: false,
      status: 403,
      error: NOT_YOUR_REPORT,
    };
  }

  /*
   * An edit is not a decision, and not a signature either.
   *
   * This one function carries the whole record, `status` and the admin
   * signature included — which is how the office's dialogs save their decision
   * — and both the portal action and `/api/incidents/update` let a teacher
   * through it. Sending `status: 1` here approved the report and pushed
   * "Incident Updated" to the family without the Approve button existing for
   * that person; `admin_sign_file` signed the office's line in their name.
   */
  if (
    !OFFICE_ROLES.includes(user.role as Role) &&
    !(await writtenRoleDecides(user, input.id)) &&
    (input.status !== undefined ||
      clean(input.rejection_reason) ||
      files.adminSign)
  ) {
    return {
      ok: false,
      status: 403,
      error:
        "Only the school office can approve, reject or sign off an incident report.",
    };
  }

  // Status / rejection_reason rule.
  if (input.status === 2 && !clean(input.rejection_reason)) {
    return {
      ok: false,
      status: 422,
      error: "Rejection reason is required.",
      fieldErrors: {
        rejection_reason: ["The rejection reason field is required."],
      },
    };
  }

  if (input.student_id) {
    /* A child already on the report counts as valid even after they leave the
       school: the report is a record of something that happened while they were
       here, and it must still be editable. */
    const valid = await repo.validKidIds(input.student_id);
    for (const id of await repo.studentIdsForIncident(input.id)) valid.add(id);
    if (input.student_id.some((s) => !valid.has(s))) {
      return {
        ok: false,
        status: 422,
        error: "Choose a student from the list.",
        fieldErrors: { student_id: ["Choose a student from the list."] },
      };
    }
  }
  if (
    input.teacher_id != null &&
    !(await repo.teacherExists(input.teacher_id))
  ) {
    return {
      ok: false,
      status: 422,
      error: "Choose a staff member from the list.",
      fieldErrors: { teacher_id: ["Choose a staff member from the list."] },
    };
  }

  const data: Prisma.incidentsUncheckedUpdateInput = {
    updated_by: BigInt(user.id),
  };
  if (input.teacher_id != null) data.teacher_id = BigInt(input.teacher_id);
  if (input.nature_of_injury)
    data.nature_of_injury = input.nature_of_injury.trim();
  if (input.first_aid_administered !== undefined)
    data.first_aid_administered = clean(input.first_aid_administered);
  if (input.parent_notified !== undefined)
    data.parent_notified = clean(input.parent_notified);
  if (clean(input.incident_date))
    data.incident_date = toDate(input.incident_date);
  if (clean(input.incident_time))
    data.incident_time = toTime(input.incident_time);
  if (input.note !== undefined) data.note = clean(input.note);
  if (input.staff_only !== undefined) data.staff_only = input.staff_only;

  if (input.status !== undefined) {
    data.status = input.status;
    data.rejection_reason =
      input.status === 2 ? clean(input.rejection_reason) : null;
  }

  if (files.incidentPic) {
    const stored = await saveUpload(files.incidentPic, "images/incident");
    data.incident_pic = stored.path;
    if (existing.incident_pic) await deleteUpload(existing.incident_pic);
  }

  // Signature files (API parity) — all land under storage/incidents/{id}/.
  const dir = `incidents/${input.id}`;
  if (files.adminSign) {
    const stored = await saveUpload(files.adminSign, dir);
    data.sign_url = dir;
    data.admin_sign_file = stored.path;
  }
  if (files.teacherSign) {
    const stored = await saveUpload(files.teacherSign, dir);
    data.sign_url = dir;
    data.teacher_sign_file = stored.path;
  }
  if (files.parentSign) {
    const stored = await saveUpload(files.parentSign, dir);
    data.sign_url = dir;
    data.parent_sign_file = stored.path;
  }

  await repo.updateIncident(input.id, data);
  if (input.student_id) await repo.syncStudents(input.id, input.student_id);

  await logActivity({
    actorId: user.id,
    model: "Incident",
    modelId: input.id,
    action: "updated",
    /* What happened to a child is only named; whether the report was
       approved or sent back is the office's own, and is shown. */
    changes: {
      fields: auditDiff(
        existing as unknown as Record<string, unknown>,
        data as Record<string, unknown>,
      ).map((change) =>
        change.field === "status"
          ? change
          : { field: change.field, label: change.label },
      ),
    },
  });

  // FCM (legacy IncidentController@update): on approval (status 1), notify the primary +
  // secondary parents of each involved student.
  if (input.status === 1 && input.student_id?.length) {
    try {
      const names = await repo.kidNames(input.student_id);
      for (const kidId of input.student_id) {
        await notify({
          receiverUserIds: await recipients.allParentUserIdsForKid(kidId),
          title: "Incident Updated",
          body: `The incident involving ${names.get(kidId) ?? "a student"} has been updated.`,
          studentId: kidId,
          data: screenData(SCREEN.incidents(input.id)),
          senderUserId: user.id,
        });
      }
    } catch (err) {
      console.error("[incidents] notify failed", err);
    }
  }

  return { ok: true };
}

/** What an attempt to remove a report can come back as. */
export type DeleteIncidentResult = "ok" | "not-found" | "not-their-report";

/**
 * Remove a report — the same reach as editing one.
 *
 * `/api/incidents/delete/:id` asked only for a school role, so any teacher
 * could soft-delete any report in the school by id. The app offers Delete to
 * every member of staff on the reports their list holds, and that list is the
 * children of their own rooms, so the rule that fits the button is the edit
 * rule and not the office's: whoever the report names, or a teacher of the
 * child it is about, at any status. A report about a child outside their rooms
 * is the hole, and it is what closes here. The office removes any report.
 *
 * The refusal is said out loud rather than dressed up as "we could not find
 * that report", which is what every failure here used to look like.
 */
export async function deleteIncident(
  id: number,
  user: AuthUser,
): Promise<DeleteIncidentResult> {
  const existing = await repo.findIncident(id);
  if (!existing) return "not-found";
  if (!(await canEditIncident(id, user))) return "not-their-report";
  await repo.softDeleteIncident(id, user.id);
  await logActivity({
    actorId: user.id,
    model: "Incident",
    modelId: id,
    action: "deleted",
  });
  return "ok";
}

/**
 * Settling a report is the office's, and only the office's.
 *
 * The same rule the notes and media queues keep, asked in the same place —
 * inside the function that writes the decision, so it holds under whichever
 * surface called it. Approving releases "Incident Updated" to the family, and
 * the person who filed the report is not the person who decides it.
 */
async function requireOffice(
  user: AuthUser,
  action: string,
  incidentId: number,
): Promise<void> {
  if (OFFICE_ROLES.includes(user.role as Role)) return;
  if (await writtenRoleDecides(user, incidentId)) return;
  throw new ApiError(`Only the school office can ${action}.`, 403);
}

/** Decline (reject): set status=2 + rejection_reason. */
export async function declineIncident(
  id: number,
  rejectionReason: string,
  user: AuthUser,
): Promise<boolean> {
  await requireOffice(user, "reject an incident report", id);
  const existing = await repo.findIncident(id);
  if (!existing) return false;
  await repo.updateIncident(id, {
    status: 2,
    rejection_reason: rejectionReason.trim(),
    updated_by: BigInt(user.id),
  });
  await logActivity({
    actorId: user.id,
    model: "Incident",
    modelId: id,
    action: "rejected",
  });
  return true;
}

/** Approve: save the admin signature, set sign_url + admin_sign_file + status=1. */
export async function approveIncident(
  id: number,
  signature: Uploadable,
  user: AuthUser,
): Promise<boolean> {
  await requireOffice(user, "approve an incident report", id);
  const existing = await repo.findIncident(id);
  if (!existing) return false;
  const dir = `incidents/${id}`;
  const stored = await saveUpload(signature, dir);
  await repo.updateIncident(id, {
    sign_url: dir,
    admin_sign_file: stored.path,
    status: 1,
    updated_by: BigInt(user.id),
  });
  await logActivity({
    actorId: user.id,
    model: "Incident",
    modelId: id,
    action: "approved",
  });

  // FCM (legacy IncidentController@update, status→1): the admin approval notifies each involved
  // student's primary + secondary parents that the incident has been updated.
  try {
    const studentIds = await repo.studentIdsForIncident(id);
    if (studentIds.length) {
      const names = await repo.kidNames(studentIds);
      for (const kidId of studentIds) {
        await notify({
          receiverUserIds: await recipients.allParentUserIdsForKid(kidId),
          title: "Incident Updated",
          body: `The incident involving ${names.get(kidId) ?? "a student"} has been updated.`,
          studentId: kidId,
          data: screenData(SCREEN.incidents(id)),
          senderUserId: user.id,
        });
      }
    }
  } catch (err) {
    console.error("[incidents] notify failed", err);
  }

  return true;
}

/** What a member of staff's attempt to sign can come back as. */
export type TeacherSignResult = "ok" | "not-found" | "not-their-report";

/**
 * Teacher signature: save the file, set sign_url + teacher_sign_file (no notification).
 *
 * Asked here rather than only in the portal action, because the app signs
 * through `/api/incidents/teacher-sign`, which took the id from the request and
 * asked nobody — every report in the school could be signed in a teacher's
 * name. The staff line is the staff's: whoever the report names, or a teacher
 * of the child it is about, at any status.
 */
export async function storeTeacherSignature(
  id: number,
  signature: Uploadable,
  user: AuthUser,
): Promise<TeacherSignResult> {
  const existing = await repo.findIncident(id);
  if (!existing) return "not-found";
  if (!(await canEditIncident(id, user))) return "not-their-report";
  const dir = `incidents/${id}`;
  const stored = await saveUpload(signature, dir);
  await repo.updateIncident(id, {
    sign_url: dir,
    teacher_sign_file: stored.path,
    updated_by: BigInt(user.id),
  });
  await logActivity({
    actorId: user.id,
    model: "Incident",
    modelId: id,
    action: "updated",
    changes: { fields: [namedChange("teacher_sign_file", "Staff signature")] },
  });
  return "ok";
}

/** What a parent's attempt to sign can come back as. */
export type ParentSignResult = "ok" | "not-found" | "not-their-child";

/**
 * A parent signing the incident report for their own child.
 *
 * The legacy app has parents sign through `incidents/update`, which this API
 * keeps closed to them — that route rewrites the whole record, and a parent has
 * no business doing that to say "I have read this". So signing has its own way
 * in, the same shape the teacher's does.
 *
 * The one thing the legacy route never checked is checked here: that the
 * incident is about a child of theirs. Without it any parent could sign any
 * other family's report.
 */
export async function storeParentSignature(
  id: number,
  signature: Uploadable,
  user: AuthUser,
): Promise<ParentSignResult> {
  const existing = await repo.findIncident(id);
  if (!existing) return "not-found";

  const [onIncident, theirs] = await Promise.all([
    repo.studentIdsForIncident(id),
    repo.kidIdsForParent(user.id),
  ]);
  const mine = new Set(theirs);
  if (!onIncident.some((studentId) => mine.has(studentId))) {
    return "not-their-child";
  }

  const dir = `incidents/${id}`;
  const stored = await saveUpload(signature, dir);
  await repo.updateIncident(id, {
    sign_url: dir,
    parent_sign_file: stored.path,
    updated_by: BigInt(user.id),
  });
  await logActivity({
    actorId: user.id,
    model: "Incident",
    modelId: id,
    action: "updated",
    changes: { fields: [namedChange("parent_sign_file", "Parent signature")] },
  });
  return "ok";
}

/**
 * Incident report PDF (legacy `downloadIncidentPdf` → `exportIncidentReport.pdf`). Returns the
 * raw PDF bytes, or null if the incident does not exist.
 */
export async function exportIncidentReport(
  id: number,
): Promise<Uint8Array | null> {
  const detail = await getIncident(id);
  if (!detail) return null;
  const { renderIncidentReportPdf } =
    await import("@/server/pdf/incident-report");
  return renderIncidentReportPdf({
    students: detail.students,
    teacher_name: detail.teacher_name,
    nature_of_injury: detail.nature_of_injury,
    incident_date: detail.incident_date,
    incident_time: detail.incident_time,
    note: detail.note,
    first_aid_administered: detail.first_aid_administered,
    parent_notified: detail.parent_notified,
    incident_pic: incidentPicPath(detail.incident_pic),
    admin_sign_file: incidentSignPath(detail.sign_url, detail.admin_sign_file),
    teacher_sign_file: incidentSignPath(
      detail.sign_url,
      detail.teacher_sign_file,
    ),
    parent_sign_file: incidentSignPath(
      detail.sign_url,
      detail.parent_sign_file,
    ),
  });
}
