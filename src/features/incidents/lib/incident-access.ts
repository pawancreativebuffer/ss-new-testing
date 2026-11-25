/**
 * Who may change an incident report.
 *
 * Reading and editing are not the same question here, so they are not the same
 * rule. `canReadIncident` keeps a colleague's unapproved report out of a
 * teacher's hands — it is also what guards the report's photo and the signed
 * media URLs — and that is right for reading: a report nobody has reviewed yet
 * is not school news. But a report is written at the gate and finished in the
 * staffroom. The teacher who was there with the child has to be able to correct
 * what another teacher typed and add their own signature to it while it is
 * still pending, which is exactly the moment reading is narrowest. Widening the
 * read rule to cover that would open every pending report, and its photo, to
 * anyone in the room's staff list; so editing gets its own, narrower question
 * instead, and the two live side by side.
 *
 * Who that leaves: the office, any report. A teacher, the report that names
 * them as the staff present, or one about a child in their own rooms — at any
 * status, because pending is when it is still being written. A family signs
 * their own line through `storeParentSignature` and edits nothing.
 *
 * The decision is kept here, away from Prisma, so a test can ask it role by
 * role; the caller resolves the roster and hands it over as plain ids.
 */
import { OFFICE_ROLES, ROLE, type Role } from "@/config/constants";

export interface IncidentEditor {
  /** The account asking. A role nobody recognises may change nothing. */
  role: number | null | undefined;
  /**
   * `teachers.id` for this account — the id a report carries as the staff
   * member who was present. `null` when the account has no staff row.
   */
  teacherId?: number | null;
  /**
   * The children the editor's own rooms hold. Only a teacher is scoped by it,
   * so the office is never asked for a roster it does not need.
   */
  ownKidIds?: number[];
}

export interface IncidentFacts {
  /** `incidents.teacher_id` — the staff member the report names. */
  teacherId: number | null;
  /** The children the report is about (`incident_students`). */
  studentIds: number[];
}

/** Whether this role's own roster has to be read before deciding. */
export function needsOwnKidIds(role: number | null | undefined): boolean {
  return role === ROLE.TEACHER;
}

export function mayEditIncident(
  editor: IncidentEditor,
  incident: IncidentFacts,
): boolean {
  if (OFFICE_ROLES.includes(editor.role as Role)) return true;
  if (editor.role !== ROLE.TEACHER) return false;

  /* The report names them as the staff present — theirs, at any status. */
  if (editor.teacherId != null && incident.teacherId === editor.teacherId) {
    return true;
  }

  const roster = editor.ownKidIds ?? [];
  return incident.studentIds.some((kidId) => roster.includes(kidId));
}
