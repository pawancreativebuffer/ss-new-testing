/**
 * The parents of a student, as the record actually holds them.
 *
 * A student's parents live in `kid_second_parents` — one row each — but only the
 * students added through the portal have any. Everyone on the roll before that
 * carries their contact in the student's own `guardian_*` columns instead, which
 * is what the list's Contact column reads and why a record can show a parent on
 * the list and none at all when it is opened.
 *
 * So when there are no rows, the flat block is read as the one parent it
 * describes. The phone app does exactly this (`parentsOf` in
 * `students.schema.ts`); without it the school is told it has no contact for a
 * child whose record plainly names one, and asked to type it in again.
 */
import type { StudentDetail, StudentGuardian } from "./types";

/**
 * A parent that has no row yet is given this id — the flat block is part of the
 * student, not a record of its own. Saving the list writes it as a real row.
 */
export const UNSAVED_GUARDIAN_ID = 0;

export function guardiansOf(
  student: Pick<
    StudentDetail,
    | "guardians"
    | "guardian_name"
    | "guardian_relationship"
    | "guardian_phone_number"
    | "guardian_address"
    | "guardian_email"
    | "em_parent_name"
  >,
): StudentGuardian[] {
  if (student.guardians.length > 0) return student.guardians;

  const name = student.guardian_name?.trim();
  if (!name) return [];

  const emergency = student.em_parent_name?.trim();
  return [
    {
      id: UNSAVED_GUARDIAN_ID,
      name,
      relationship: student.guardian_relationship,
      phone_number: student.guardian_phone_number,
      email: student.guardian_email,
      address: student.guardian_address,
      is_primary: true,
      /* The only contact on the record is the one the school calls first,
         unless its emergency block names somebody else. */
      parent_priority: !emergency || emergency === name ? 1 : 0,
    },
  ];
}
