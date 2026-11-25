/**
 * Asking the wall for one child.
 *
 * A family with two children reads one wall at a time — the switcher at the top
 * names whose. "All" used to mean every child they have, so the name said one
 * thing and the photographs below it said two: a private post about one child
 * sitting on the other's wall, read by a parent who had asked for neither.
 *
 * What a child's "all" should hold is their own posts and the school's. A
 * school-wide post belongs to no child (`kid_id` is NULL) and reaches every
 * family, so narrowing to a child must not throw those away — that is why this
 * answers with a scope rather than an exact match.
 *
 * The office is the exception. They pick a child out of a filter sheet to look
 * at that child, and folding the school's notices into the answer would bury
 * what they went looking for.
 */
export interface ChildScopeRequest {
  /** Which tab the wall is showing. */
  tab: string;
  /** The office may filter by child exactly; everyone else is narrowing their own. */
  isOffice: boolean;
  /** The child asked for. */
  kidId: number;
  /** The children this reader may see at all; `undefined` means every child. */
  scope: number[] | undefined;
}

export type ChildScope =
  /** Only this child's posts — nothing of the school's. */
  | { kind: "exact"; kidId: number }
  /** This child's posts and the school's, which belong to no child. */
  | { kind: "withSchool"; kidIds: number[] }
  /** A child this reader may not see: an empty wall, not an error. */
  | { kind: "none" };

export function childScope(request: ChildScopeRequest): ChildScope {
  const { tab, isOffice, kidId, scope } = request;

  if (tab !== "all" || isOffice) return { kind: "exact", kidId };

  const theirs = scope === undefined || scope.includes(kidId);
  return theirs ? { kind: "withSchool", kidIds: [kidId] } : { kind: "none" };
}
