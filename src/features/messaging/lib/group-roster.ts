/**
 * Who is in a child's chat today.
 *
 * `group_member` was being read as the answer, and it is only ever added to —
 * nobody is removed from it. So it remembers people who no longer belong: a
 * teacher put into an office group by the old app, a parent who has since been
 * unlinked from the child, a child's own login filed with the parent role. Each
 * of them went on being sent the push for every message in that chat — and the
 * push carries the message's text — and could open the chat as well, because
 * the same table was what decided who may read it.
 *
 * The roster is therefore the members who are *also* entitled to be there now:
 *
 *  - the school office, in every group;
 *  - the child's current parents, from both of the tables parents live in;
 *  - for a classroom group, the teachers of the child's rooms — never for an
 *    office group, which is the family and the front desk and nobody else.
 *
 * `group_member` still has to agree, so a person is never added to a chat by
 * this; it only stops answering for the ones who have left. And each person is
 * sorted by what they are entitled to, not by the `role` written on their
 * member row, which is not to be trusted either: a child's login and a
 * fundraising account both sit in those rows as "parents".
 */

export interface RosterFacts {
  /** Everybody `group_member` lists for the group. */
  memberIds: readonly number[];
  /** The office — admins and school admins — as it stands today. */
  adminIds: readonly number[];
  /** The child's parents, from `kid_parents` and `kid_second_parents`. */
  parentIds: readonly number[];
  /** The teachers of the child's rooms. Empty for an office group. */
  teacherIds: readonly number[];
}

export interface Roster {
  /** Everyone who is in the chat. */
  all: number[];
  /** The school side of it — who a family's private thread also reaches. */
  staff: number[];
  /** The family side. */
  parents: number[];
}

export function currentRoster(facts: RosterFacts): Roster {
  const staffAllowed = new Set([...facts.adminIds, ...facts.teacherIds]);
  const parentsAllowed = new Set(facts.parentIds);

  const members = [...new Set(facts.memberIds.map(Number))].filter(
    (id) => Number.isFinite(id) && id > 0,
  );
  const staff = members.filter((id) => staffAllowed.has(id));
  const parents = members.filter((id) => parentsAllowed.has(id));

  return { all: [...staff, ...parents], staff, parents };
}
