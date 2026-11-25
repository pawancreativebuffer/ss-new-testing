/**
 * Whose answers these are.
 *
 * The questionnaire is the health screening a family answers at drop-off —
 * whether the child slept, whether they have a temperature, what changed since
 * yesterday. The questions are the school's and everyone reads them; the
 * answers belong to the person who gave them and to the office that acts on
 * them, and to nobody else.
 *
 * Every door onto the answers was open to any token. Reading took a bare user
 * id, so walking the numbers collected the morning's answers for every family
 * in the school. Writing was worse: the account to write *for* came out of the
 * request body, and the write deletes what is there before it writes, so one
 * call replaced another family's answers with words they never said — and the
 * caller's id was recorded beside them without ever being compared to it.
 *
 * Two rules, then, and the same shape for reading and for writing: your own, or
 * the office's. A teacher is not in this — they are given the child at the door,
 * not the family's medical answers — and a role nobody recognises gets nothing.
 */
import { OFFICE_ROLES, type Role } from "@/config/constants";

export interface ResponseViewer {
  id: number;
  role: number | null | undefined;
}

/** The office — whoever reads the morning's screenings and acts on them. */
export function isOfficeRole(role: number | null | undefined): boolean {
  return OFFICE_ROLES.includes(role as Role);
}

/** Their own answers, or the office's reading of anybody's. */
export function mayReadResponses(
  viewer: ResponseViewer,
  subjectUserId: number,
): boolean {
  if (isOfficeRole(viewer.role)) return true;
  return viewer.id === subjectUserId;
}

/**
 * The same rule for the write, because the write replaces what is there.
 *
 * Correcting an answer is something a family does for themselves and the office
 * does for a family that rang up about it; it is not something one family does
 * to another.
 */
export function mayWriteResponses(
  viewer: ResponseViewer,
  subjectUserId: number,
): boolean {
  return mayReadResponses(viewer, subjectUserId);
}

/** Listing who has answered at all is the office's sheet. */
export function mayListResponders(role: number | null | undefined): boolean {
  return isOfficeRole(role);
}
