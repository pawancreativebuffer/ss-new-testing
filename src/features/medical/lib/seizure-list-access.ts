/**
 * How far the seizure list reaches, and how much of it one request may take.
 *
 * `POST /api/track-seizure/list` asked only for a school-portal token, which is
 * roles 1, 2 and 5 — so any teacher pulled the whole school's seizure log:
 * every child's name, dates, durations, what was given and what happened
 * afterwards. A seizure record is the most private thing this app holds, and a
 * teacher's reach everywhere else in the module is the children on their own
 * roster. That is the reach here too.
 *
 * The size of the answer was the second half of the same problem: `limit=0` was
 * carried over from the legacy "give me everything" and set the page to a
 * hundred thousand rows, stepping straight over the 500 the request schema
 * clamps every other list to. So one call could take the lot in one go.
 */
import { ROLE } from "@/config/constants";

/** The ceiling every list in the app shares (`paginationSchema`). */
export const SEIZURE_PAGE_LIMIT = 500;

/**
 * The page size to actually read, given the legacy `limit` and the asked size.
 *
 * `limit=0` still means "as much as you can have" — the clients that send it
 * expect one answer, not a cursor — it is simply no longer unbounded.
 */
export function seizurePageSize(
  limit: number | undefined,
  pageSize: number,
): number {
  if (limit === 0) return SEIZURE_PAGE_LIMIT;
  return Math.min(pageSize, SEIZURE_PAGE_LIMIT);
}

/**
 * Which children's logs this reader may see.
 *
 * `undefined` is the office — every child. A list of ids is a teacher's own
 * rooms, and an empty list is nobody at all: a teacher with no room, or an
 * account whose role has no business with a medical record. Naming "nobody"
 * out loud is the point; leaving the filter off would hand over the school.
 */
export function seizureListScope(
  role: number | null | undefined,
  /** The children of this teacher's rooms. Read only when the role is a teacher. */
  ownKidIds: number[],
): number[] | undefined {
  if (role === ROLE.SCHOOL_ADMIN) return undefined;
  if (role === ROLE.TEACHER) return ownKidIds;
  return [];
}

/** Whether this reader's scope has to be read from their rooms first. */
export function needsOwnKidIds(role: number | null | undefined): boolean {
  return role === ROLE.TEACHER;
}
