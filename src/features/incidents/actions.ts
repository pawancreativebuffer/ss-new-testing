"use server";

/**
 * Server actions for the Incidents feature (web UI). Authenticates via the session cookie and
 * enforces the `schoolAdminOnly` gate (roles ADMIN/SCHOOL_ADMIN/TEACHER — the same set as
 * `SCHOOL_PORTAL_ROLES`), then delegates to the incidents service. Create/update receive
 * `FormData` (so the photo + signature files upload).
 */
import { revalidatePath } from "next/cache";

import { OFFICE_ROLES, ROLE, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { canReadKid } from "@/server/auth/kid-access";
import { fileOrKey } from "@/server/http";
import { can } from "@/server/rbac/access";
import { officeUser, staffUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import type { Uploadable } from "@/server/storage";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

import {
  incidentCreateSchema,
  incidentDeclineSchema,
  incidentListQuerySchema,
  incidentUpdateSchema,
} from "./schemas";
import {
  approveIncident,
  canEditIncident,
  createIncident,
  declineIncident,
  deleteIncident,
  listIncidents,
  listIncidentsForStudent,
  storeTeacherSignature,
  updateIncident,
} from "./services/incidents.service";
import type { IncidentListItem } from "./types";

type ActionResult<T = undefined> =
  | ({ ok: true } & (T extends undefined ? object : { data: T }))
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/** Allowed: ADMIN(1), SCHOOL_ADMIN(5), TEACHER(2). */
/** Staff — or a written role with `needed` on Incidents (Read to look). */
async function requireSchoolUser(
  needed: AccessLevel = "read",
): Promise<AuthUser | null> {
  return staffUser("incidents", needed);
}

/**
 * Settling a report is the office's, and only the office's.
 *
 * A teacher writes the report and reads it; approving it releases "Incident
 * Updated" to the family, and declining it says the report was wrong. Both
 * were behind the school-portal role, so the person who filed a report could
 * approve their own — which is the same bug the notes and media queues already
 * had fixed (`src/server/auth/approval-is-office-only.test.ts`), with incidents
 * simply left off that list. The admin signature line is the office's too: it
 * is the office signing as the office.
 */
/**
 * The office — or a written role with Admin on Incidents. Whether the report
 * is about a child within that role's reach is the service's question.
 */
async function requireOfficeUser(): Promise<AuthUser | null> {
  return officeUser("incidents", "admin");
}

/** What a teacher is told when they reach for the decision. */
const OFFICE_ONLY = "Only the office can approve or reject an incident report.";

/** What a teacher is told about a report that is not theirs to see. */
const NOT_YOUR_REPORT =
  "This report is open to the office and to the student's own teachers.";

/** Signing the office's own line on a report. */
const ADMIN_LINE_IS_OFFICES =
  "Only the office can sign the administrator's line.";

/**
 * May this caller change this report?
 *
 * Every action here took the id straight from the request and asked nobody, so
 * a teacher could edit or sign any report in the school. It asks
 * `canEditIncident` rather than `canReadIncident`: reading a colleague's report
 * waits for the office to approve it, while editing and signing must work while
 * the report is still pending — see `./lib/incident-access`. The service asks
 * the same question again, for the app's own doors; this is here so the portal
 * can say why.
 */
async function mayChangeIncident(
  user: AuthUser,
  incidentId: number,
): Promise<boolean> {
  return canEditIncident(incidentId, user);
}

function flatten(
  fieldErrors: Record<string, string[]> | undefined,
): Record<string, string> | undefined {
  if (!fieldErrors) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(fieldErrors)) {
    if (v[0]) out[k] = v[0];
  }
  return out;
}

/** Paginated list — consumed by the client table (TanStack Query). */
export async function listIncidentsAction(
  input: unknown,
): Promise<PageResult<IncidentListItem>> {
  const user = await requireSchoolUser();
  if (!user)
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };
  const query = incidentListQuerySchema.parse(input ?? {});
  return listIncidents(query, user);
}

/** All incidents involving one student (student-profile Incidents tab). */
export async function getStudentIncidentsAction(
  studentId: number,
): Promise<IncidentListItem[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  /* Its neighbour `listIncidents` narrows a teacher to their own rooms; this
     one took the id from the tab and answered with every report about that
     child, whatever room they are in and whatever state the report is in. */
  if (!(await canReadKid(user, studentId, "incidents"))) return [];
  const all = await listIncidentsForStudent(studentId);
  /* Below Admin, a written role reads a child's approved reports and the
     ones that name it — as on the list. */
  if (user.role === ROLE.CUSTOM && !(await can(user, "incidents", "admin"))) {
    const reportsOwn = await Promise.all(
      all.map(
        async (row) =>
          row.status === 1 || (await mayChangeIncident(user, row.id)),
      ),
    );
    return all.filter((_, index) => reportsOwn[index]);
  }
  return all;
}

/** All matching incidents (no pagination) — for CSV export. */
export async function exportIncidentsAction(
  input: unknown,
): Promise<IncidentListItem[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  const base = incidentListQuerySchema.parse(input ?? {});
  const result = await listIncidents(
    { ...base, page: 1, pageSize: 5000 },
    user,
  );
  return result.items;
}

function parseJson<T>(formData: FormData): T | null {
  try {
    return JSON.parse(String(formData.get("payload") ?? "{}")) as T;
  } catch {
    return null;
  }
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

export async function createIncidentAction(
  formData: FormData,
): Promise<ActionResult<{ id: number }>> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };

  const raw = parseJson(formData);
  if (raw == null)
    return {
      ok: false,
      error: "We could not read what was sent. Please try again.",
    };
  const parsed = incidentCreateSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: flatten(
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      ),
    };
  }

  const res = await createIncident(
    parsed.data,
    user,
    {
      incidentPic: await fileFrom(formData, "incident_pic"),
      teacherSign: await fileFrom(formData, "teacher_sign_file"),
    },
    false, // web: teacher may omit teacher_id
  );
  if (!res.ok) {
    return {
      ok: false,
      error: res.error ?? "Please fix the highlighted fields.",
      fieldErrors: flatten(res.fieldErrors),
    };
  }
  revalidatePath(ROUTES.schoolAdmin.incidents);
  return { ok: true, data: { id: res.id as number } };
}

export async function updateIncidentAction(
  id: number,
  formData: FormData,
): Promise<ActionResult<{ id: number }>> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };

  const raw = parseJson<Record<string, unknown>>(formData);
  if (raw == null)
    return {
      ok: false,
      error: "We could not read what was sent. Please try again.",
    };
  const parsed = incidentUpdateSchema.safeParse({ ...raw, id });
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: flatten(
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      ),
    };
  }

  if (!(await mayChangeIncident(user, id))) {
    return { ok: false, error: NOT_YOUR_REPORT };
  }

  /*
   * The edit form is not a second way to approve.
   *
   * `incidentUpdateSchema` carries `status` and `rejection_reason`, which is
   * how the office's own dialogs save their decision through this same service
   * — so a teacher who added `status: 1` to an ordinary edit released the
   * report to the family without ever touching Approve.
   */
  /* A written role with Admin on Incidents decides too — the service checks
     the report is about a child within its reach. */
  const isOffice =
    OFFICE_ROLES.includes(user.role as Role) ||
    (user.role === ROLE.CUSTOM && (await can(user, "incidents", "admin")));
  if (
    !isOffice &&
    (parsed.data.status != null || parsed.data.rejection_reason)
  ) {
    return { ok: false, error: OFFICE_ONLY };
  }

  const res = await updateIncident(parsed.data, user, {
    incidentPic: await fileFrom(formData, "incident_pic"),
    teacherSign: await fileFrom(formData, "teacher_sign_file"),
  });
  if (!res.ok) {
    return {
      ok: false,
      error: res.error ?? "Unable to update incident.",
      fieldErrors: flatten(res.fieldErrors),
    };
  }
  revalidatePath(ROUTES.schoolAdmin.incidents);
  revalidatePath(ROUTES.schoolAdmin.incidentDetail(id));
  return { ok: true, data: { id } };
}

export async function deleteIncidentAction(id: number): Promise<ActionResult> {
  /*
   * Deleting a report is the office's and the child's own teachers'.
   *
   * It was office-only here while the app offered "Delete report" to every
   * teacher and the detail page below offers it to anyone who can open a
   * report — so the same button worked on a phone and was refused in a
   * browser. The service holds the rule for both doors now (`canEditIncident`:
   * whoever the report names, or a teacher of a child in their own rooms), and
   * this asks only for a portal login so that rule is the one that answers.
   */
  const user = await requireSchoolUser("write");
  if (!user) return { ok: false, error: NOT_YOUR_REPORT };
  const result = await deleteIncident(id, user);
  if (result === "not-found")
    return {
      ok: false,
      error: "We could not find that report. It may have been removed.",
    };
  if (result === "not-their-report")
    return { ok: false, error: NOT_YOUR_REPORT };
  revalidatePath(ROUTES.schoolAdmin.incidents);
  return { ok: true };
}

export async function declineIncidentAction(
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireOfficeUser();
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const parsed = incidentDeclineSchema.safeParse({
    incident_id: formData.get("incident_id"),
    rejection_reason: formData.get("rejection_reason"),
  });
  if (!parsed.success) {
    return {
      ok: false,
      error: "A reason is required.",
      fieldErrors: flatten(
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      ),
    };
  }
  const ok = await declineIncident(
    parsed.data.incident_id,
    parsed.data.rejection_reason,
    user,
  );
  if (!ok)
    return {
      ok: false,
      error: "We could not find that report. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.incidents);
  revalidatePath(ROUTES.schoolAdmin.incidentDetail(parsed.data.incident_id));
  return { ok: true };
}

export async function approveIncidentAction(
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireOfficeUser();
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const incidentId = Number(formData.get("incident_id"));
  if (!Number.isInteger(incidentId) || incidentId <= 0) {
    return {
      ok: false,
      error:
        "We could not tell which report that was. Please reopen it and try again.",
    };
  }
  const signature = await fileFrom(formData, "approval_signature");
  if (!signature) {
    return {
      ok: false,
      error: "A signature is required to approve.",
      fieldErrors: {
        approval_signature: "The approval signature is required.",
      },
    };
  }
  const ok = await approveIncident(incidentId, signature, user);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that report. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.incidents);
  revalidatePath(ROUTES.schoolAdmin.incidentDetail(incidentId));
  return { ok: true };
}

/**
 * The office signing its own line — the same call the phone makes
 * (`POST /api/incidents/update` with `admin_sign_file_key`).
 *
 * Signing is not approving: an admin usually signs when the report is written
 * and lets it through later, once staff and the family have signed too.
 */
export async function adminSignIncidentAction(
  formData: FormData,
): Promise<ActionResult> {
  /* The office's own line on the form — see the note above. */
  const user = await requireOfficeUser();
  if (!user) return { ok: false, error: ADMIN_LINE_IS_OFFICES };
  const incidentId = Number(formData.get("incident_id"));
  if (!Number.isInteger(incidentId) || incidentId <= 0) {
    return {
      ok: false,
      error:
        "We could not tell which report that was. Please reopen it and try again.",
    };
  }
  const signature = await fileFrom(formData, "admin_sign_file");
  if (!signature) return { ok: false, error: "A signature is required." };

  const res = await updateIncident({ id: incidentId }, user, {
    adminSign: signature,
  });
  if (!res.ok) {
    return { ok: false, error: res.error ?? "Unable to save the signature." };
  }
  revalidatePath(ROUTES.schoolAdmin.incidents);
  revalidatePath(ROUTES.schoolAdmin.incidentDetail(incidentId));
  return { ok: true };
}

export async function teacherSignIncidentAction(
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const incidentId = Number(formData.get("incident_id"));
  if (!Number.isInteger(incidentId) || incidentId <= 0) {
    return {
      ok: false,
      error:
        "We could not tell which report that was. Please reopen it and try again.",
    };
  }
  const signature = await fileFrom(formData, "teacher_sign_file");
  if (!signature) {
    return {
      ok: false,
      error: "A signature is required.",
      fieldErrors: { teacher_sign_file: "The signature is required." },
    };
  }
  /* A member of staff signs the reports that are theirs to sign — the ones
     they are named on, or about a child in their rooms. */
  if (!(await mayChangeIncident(user, incidentId))) {
    return { ok: false, error: NOT_YOUR_REPORT };
  }
  const result = await storeTeacherSignature(incidentId, signature, user);
  if (result === "not-found")
    return {
      ok: false,
      error: "We could not find that report. It may have been removed.",
    };
  if (result === "not-their-report")
    return { ok: false, error: NOT_YOUR_REPORT };
  revalidatePath(ROUTES.schoolAdmin.incidents);
  revalidatePath(ROUTES.schoolAdmin.incidentDetail(incidentId));
  return { ok: true };
}
