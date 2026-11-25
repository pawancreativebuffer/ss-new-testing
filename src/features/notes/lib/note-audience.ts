/**
 * Who may read a note, and who may write one.
 *
 * The list already asks this properly — `listScope` gives a teacher the
 * children of their rooms and a family their own, approved notes only — but
 * opening one note by id asked nothing at all. Note ids are consecutive, so a
 * token and a loop read every note in the school: what a teacher wrote about
 * another family's child, and the ones still waiting for the office that the
 * list deliberately keeps from families until somebody has read them.
 *
 * Writing is the same question from the other side. A note is filed *about* a
 * child and reaches that child's parents, so filing one is a thing the school
 * does: staff only, and a teacher only about the children on their own roster.
 * Editing is narrower still — the office, or whoever wrote it — because an
 * edit can move an approved note onto another child without the office seeing
 * it again.
 *
 * The decision is kept here, away from Prisma, so a test can ask it who gets
 * what for each role; a role nobody recognises gets nothing.
 */
import {
  OFFICE_ROLES,
  SCHOOL_PORTAL_ROLES,
  type Role,
} from "@/config/constants";

/** The office has read it and let it through. 2 is sent back, NULL is waiting. */
export const NOTE_APPROVED = 1;

export interface NoteReader {
  /** The account asking. Whoever wrote a note may always read it back. */
  id: number;
  /**
   * The student *user* ids whose notes this person may read — what `listScope`
   * resolves. `undefined` means every child, which only the office gets.
   */
  attendeeUserIds: number[] | undefined;
  /** A family is only ever shown a note the office has approved. */
  approvedOnly: boolean;
}

export interface NoteFacts {
  /** The child it is about, by their own user id (`notes.note_attendee_user_id`). */
  attendeeUserId: number | null;
  /** 1 approved, 2 sent back, `null` still waiting. */
  status: number | null;
  /** The account that wrote it. */
  createdByUserId: number | null;
}

export function isOfficeRole(role: number | null | undefined): boolean {
  return OFFICE_ROLES.includes(role as Role);
}

export function mayReadNote(reader: NoteReader, note: NoteFacts): boolean {
  /* Their own note, at whatever stage: a teacher watches what they wrote
     through the queue, and a rejection is addressed to them. */
  if (note.createdByUserId != null && note.createdByUserId === reader.id) {
    return true;
  }

  if (reader.attendeeUserIds !== undefined) {
    if (note.attendeeUserId == null) return false;
    if (!reader.attendeeUserIds.includes(note.attendeeUserId)) return false;
  }

  return !reader.approvedOnly || note.status === NOTE_APPROVED;
}

/**
 * Filing a note is the school's act, not a family's.
 *
 * The API took any token, so a parent could write a note about any child in the
 * school and have the office asked to approve it. Neither surface offers them
 * the form — the phone hides the button for a parent — and the server is what
 * has to say so.
 */
export function mayFileNote(role: number | null | undefined): boolean {
  return SCHOOL_PORTAL_ROLES.includes(role as Role);
}

/**
 * Editing a note — the office's, or the writer's own.
 *
 * The line a post already draws for its author. This checked only that the note
 * existed, which meant any account could keep somebody else's words, move the
 * note onto a child of their choosing and leave it approved.
 */
export function mayEditNote(
  editor: { id: number; role: number | null | undefined },
  note: { createdByUserId: number | null },
): boolean {
  if (isOfficeRole(editor.role)) return true;
  return note.createdByUserId != null && note.createdByUserId === editor.id;
}
