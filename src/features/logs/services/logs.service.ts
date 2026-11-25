import "server-only";

/**
 * Logs service (legacy `schoolManagement\LogController` + the audit tables the app writes).
 * Three read-only viewers: System Error Logs (`global_error_logs`), Activity Logs
 * (`activity_logs`), and Auth Logs (`auth_logs`). Hydrates each row's `user_id` to a name.
 */
import { iso } from "@/lib/serialize";
import { describeChanges, readChanges } from "@/server/audit/diff";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as repo from "@/server/repositories/logs.repository";

import type { AuditQuery, LogQuery } from "../schemas";
import type {
  ActivityLogRow,
  AuditLogDetail,
  AuditLogRow,
  AuthLogRow,
  ErrorLogDetail,
  ErrorLogRow,
} from "../types";

export async function listErrorLogs(
  query: LogQuery,
): Promise<PageResult<ErrorLogRow>> {
  const { rows, total } = await repo.listErrorLogs(
    query.search,
    { page: query.page, pageSize: query.pageSize },
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );
  const names = await repo.userNameMap(rows.map((r) => Number(r.user_id)));
  const items: ErrorLogRow[] = rows.map((r) => ({
    id: Number(r.id),
    user_id: r.user_id != null ? Number(r.user_id) : null,
    user_name:
      r.user_id != null ? (names.get(Number(r.user_id)) ?? null) : null,
    url: r.url,
    method: r.method,
    message: r.message,
    status_code: r.status_code,
    created_at: iso(r.created_at),
  }));
  return pageResult(items, total, {
    page: query.page,
    pageSize: query.pageSize,
  });
}

export async function getErrorLog(id: number): Promise<ErrorLogDetail | null> {
  const r = await repo.findErrorLog(id);
  if (!r) return null;
  const names = await repo.userNameMap([Number(r.user_id)]);
  return {
    id: Number(r.id),
    user_id: r.user_id != null ? Number(r.user_id) : null,
    user_name:
      r.user_id != null ? (names.get(Number(r.user_id)) ?? null) : null,
    url: r.url,
    method: r.method,
    message: r.message,
    status_code: r.status_code,
    created_at: iso(r.created_at),
    exception: r.exception,
    stack_trace: r.stack_trace,
    payload: r.payload,
    response: r.response,
    info: r.info,
  };
}

export async function listActivityLogs(
  query: LogQuery,
): Promise<PageResult<ActivityLogRow>> {
  const { rows, total } = await repo.listActivityLogs(
    query.search,
    { page: query.page, pageSize: query.pageSize },
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );
  const names = await repo.userNameMap(rows.map((r) => Number(r.user_id)));
  const items: ActivityLogRow[] = rows.map((r) => ({
    id: Number(r.id),
    user_id: r.user_id != null ? Number(r.user_id) : null,
    user_name:
      r.user_id != null ? (names.get(Number(r.user_id)) ?? null) : null,
    model: r.model,
    model_id: r.model_id != null ? Number(r.model_id) : null,
    action: r.action,
    changes: r.changes,
    created_at: iso(r.created_at),
  }));
  return pageResult(items, total, {
    page: query.page,
    pageSize: query.pageSize,
  });
}

export async function listAuthLogs(
  query: LogQuery,
): Promise<PageResult<AuthLogRow>> {
  const { rows, total } = await repo.listAuthLogs(
    query.search,
    { page: query.page, pageSize: query.pageSize },
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );
  const names = await repo.userNameMap(rows.map((r) => Number(r.user_id)));
  const items: AuthLogRow[] = rows.map((r) => ({
    id: Number(r.id),
    user_id: r.user_id != null ? Number(r.user_id) : null,
    user_name:
      r.user_id != null ? (names.get(Number(r.user_id)) ?? null) : null,
    action: r.action,
    ip_address: r.ip_address,
    user_agent: r.user_agent,
    created_at: iso(r.created_at),
  }));
  return pageResult(items, total, {
    page: query.page,
    pageSize: query.pageSize,
  });
}

/* ------------------------------- the audit log ------------------------------ */

/**
 * What a module is called, in the school's words.
 *
 * The table stores whatever the code that wrote the line called it — the old
 * PHP wrote `App\Models\Kid`, this app writes `Kid` — and neither is a word
 * the office uses. One list, so a student is a Student wherever the line came
 * from.
 */
const MODULE_LABEL: Record<string, string> = {
  Kid: "Student record",
  Kids: "Student record",
  User: "User account",
  Teacher: "Staff member",
  Attendance: "Attendance record",
  Attendances: "Attendance record",
  Incident: "Incident report",
  TrackSeizure: "Seizure log",
  Note: "Note",
  Post: "Media post",
  PostComment: "Media comment",
  Document: "Document",
  Room: "Room",
  Shift: "Shift",
  Calendar: "School calendar",
  CustomCalendarEvent: "Custom event",
  Question: "Questionnaire question",
  QuestionOption: "Questionnaire answer",
  Task: "Goal",
  Skill: "Goal type",
  KidsAssessment: "Student assessment",
  KidMedicationLog: "Medication log",
  StaffGroup: "Staff group",
  FirebaseNotification: "Push notification",
  FirebaseNotificationFailed: "Push notification",
  Payroll: "Payroll",
  Vacancy: "Job posting",
  Candidate: "Job application",
  GoalReport: "Goal report",
  Role: "Role",
  GoalTemplate: "Goal (setup)",
  GoalAssessment: "Assessment",
  StudentGoal: "Student goal",
  GoalDayStatus: "Goal day status",
  KidMedication: "Medication",
  KidPhysician: "Physician",
};

/** What was done, as a person would say it. */
const ACTION_LABEL: Record<string, string> = {
  created: "Added",
  updated: "Updated",
  deleted: "Deleted",
  restored: "Restored",
  approved: "Approved",
  rejected: "Rejected",
  viewed: "Viewed",
  downloaded: "Downloaded",
  login: "Signed in",
  logout: "Signed out",
  login_failed: "Failed sign-in",
};

function moduleLabel(model: string | null): string {
  if (!model) return "Account access";
  const bare = model.split("\\").pop() ?? model;
  return MODULE_LABEL[bare] ?? bare.replace(/([a-z])([A-Z])/g, "$1 $2");
}

function actionLabel(action: string): string {
  return (
    ACTION_LABEL[action] ??
    action.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())
  );
}

export async function listAuditLog(
  query: AuditQuery,
): Promise<PageResult<AuditLogRow>> {
  const { rows, total } = await repo.listAuditLog(
    { search: query.search, action: query.action, module: query.module },
    { page: query.page, pageSize: query.pageSize },
  );
  const names = await repo.userNameMap(rows.map((r) => Number(r.user_id)));

  /*
   * Whose goal records were opened or downloaded, by name.
   *
   * Those lines carry the child's id as their record; the office reads names.
   * Only these lines are looked up, and only the child's name is shown.
   */
  const reportKids = rows
    .filter((r) => r.model === "GoalReport" && r.model_id != null)
    .map((r) => Number(r.model_id));
  const kidNames = await repo.kidNameMap(reportKids);
  const detailsOf = (r: (typeof rows)[number]): string | null => {
    if (r.model !== "GoalReport") return describeChanges(r.action, r.changes);
    let what: string | null = null;
    try {
      const parsed = r.changes
        ? (JSON.parse(r.changes) as { what?: unknown })
        : null;
      what = typeof parsed?.what === "string" ? parsed.what : null;
    } catch {
      what = null;
    }
    const kid = r.model_id != null ? kidNames.get(Number(r.model_id)) : null;
    return [what, kid].filter(Boolean).join(" · ") || null;
  };

  const items: AuditLogRow[] = rows.map((r) => ({
    id: `${r.source}-${String(r.id)}`,
    action: r.action,
    action_label: actionLabel(r.action),
    module: moduleLabel(r.model),
    /* The record it happened to — "#146" is what the office has to match
       against a list, and nothing else in the row carries it. */
    record_id: r.model_id != null ? Number(r.model_id) : null,
    details: detailsOf(r),
    by:
      r.user_id != null
        ? (names.get(Number(r.user_id)) ?? "Someone")
        : "System",
    when: iso(r.created_at),
  }));

  return pageResult(items, total, {
    page: query.page,
    pageSize: query.pageSize,
  });
}

/** The filter's own choices — only what the log actually holds. */
export async function auditFilterOptions(): Promise<{
  modules: { value: string; label: string }[];
  actions: { value: string; label: string }[];
}> {
  const facets = await repo.auditFacets();
  const modules = new Map<string, string>();
  for (const bare of facets.models) modules.set(bare, moduleLabel(bare));
  return {
    modules: [...modules.entries()]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    actions: facets.actions
      .map((value) => ({ value, label: actionLabel(value) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  };
}

/**
 * One line of the audit log, opened.
 *
 * `id` is the list's own key (`activity-457`, `auth-98`). The record either
 * side comes back masked by the same rules the log was written with, whatever
 * wrote it — the old application stored whole rows, health details included.
 */
export async function getAuditDetail(
  key: string,
): Promise<AuditLogDetail | null> {
  const match = /^(activity|auth)-(\d+)$/.exec(key);
  if (!match) return null;
  const row = await repo.findAuditLine(
    match[1] as "activity" | "auth",
    Number(match[2]),
  );
  if (!row) return null;

  const names = await repo.userNameMap([Number(row.user_id)]);
  const isReport = row.model === "GoalReport";
  let read = readChanges(row.changes);
  let details = describeChanges(row.action, row.changes);
  if (isReport) {
    let other: Record<string, unknown> = {};
    try {
      other = row.changes
        ? (JSON.parse(row.changes) as Record<string, unknown>)
        : {};
    } catch {
      other = {};
    }
    const kid =
      row.model_id != null
        ? (await repo.kidNameMap([Number(row.model_id)])).get(
            Number(row.model_id),
          )
        : null;
    read = {
      fields: [],
      before: null,
      after: null,
      other: { ...other, student: kid },
    };
    details = [other.what, kid].filter(Boolean).join(" · ") || null;
  }

  return {
    id: key,
    action: row.action,
    action_label: actionLabel(row.action),
    module: moduleLabel(row.model),
    record_id: row.model_id != null ? Number(row.model_id) : null,
    details,
    by:
      row.user_id != null
        ? (names.get(Number(row.user_id)) ?? "Someone")
        : "System",
    when: iso(row.created_at),
    fields: read.fields,
    before: read.before,
    after: read.after,
    other: read.other,
    raw:
      read.before ||
      read.after ||
      read.fields.length ||
      Object.keys(read.other).length
        ? JSON.stringify(
            {
              fields: read.fields,
              ...(read.before ? { before: read.before } : {}),
              ...(read.after ? { after: read.after } : {}),
              ...read.other,
            },
            null,
            2,
          )
        : null,
  };
}
