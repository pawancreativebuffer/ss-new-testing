import { z } from "zod";

/** At most this many in one save — a caseload, not the whole school. */
const MAX_ASSIGNED = 500;

const ids = z
  .array(z.coerce.number().int().positive())
  .max(MAX_ASSIGNED)
  .transform((list) => [...new Set(list)]);

/** The staff a student should have: the whole list, which replaces the last. */
export const kidStaffSchema = z.object({ teacher_ids: ids });

/** The students a member of staff should have: the whole list, as above. */
export const staffKidsSchema = z.object({ kid_ids: ids });
