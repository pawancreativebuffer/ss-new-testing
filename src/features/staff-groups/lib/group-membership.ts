/**
 * Which staff groups a person is actually in.
 *
 * `listGroups` handed back every group in the school with its full member
 * list, to anybody with a portal session. For the office that is the point of
 * the screen; for a teacher it is the staffroom's address book — who is
 * grouped with whom, and the last thing said in each thread — about groups
 * they were never put in.
 *
 * The two member roles do not hold ids from the same table: role "5" stores a
 * `users.id` (an admin) and role "2" a `teachers.id`. Those number spaces
 * overlap, so a teacher is recognised by their `teachers.id` and never by
 * their login id — matching a login id against a role-2 row would make them a
 * member of whichever group happens to hold a teacher with that number.
 */
import { ROLE, type Role } from "@/config/constants";

export interface GroupViewer {
  /** The viewer's role, as the session carries it. */
  role: Role | null;
  /** Their `teachers.id`, or null when they have no staff record. */
  teacherId: number | null;
  /** Their login id — what a role "5" member row holds. */
  userId?: number;
}

export interface GroupMemberRef {
  staff_id: number;
  role: string | null;
}

/** The office reads every group in the school. */
function isOffice(role: Role | null): boolean {
  return role === ROLE.SCHOOL_ADMIN;
}

/**
 * `true` when this person is in this group.
 *
 * A viewer with no staff record is in nothing: a teacher whose `teachers` row
 * is missing cannot be named in a role-2 member row either, so an empty answer
 * is the honest one rather than a reason to show them everything.
 */
export function isGroupMember(
  viewer: GroupViewer,
  members: readonly GroupMemberRef[],
): boolean {
  if (isOffice(viewer.role)) return true;
  return isNamedInGroup(viewer, members);
}

/**
 * `true` when this person is written into the group's own member list.
 *
 * The office's "reads everything" is left out on purpose. A chat list is not a
 * management screen: it should hold the conversations somebody is in, and an
 * admin is added to every group as it is created, so asking the list itself
 * keeps the answer honest for everyone.
 *
 * Each role is looked for in the rows that can name it — an admin by their
 * login id in a role "5" row, a teacher by their `teachers.id` in any other.
 * Comparing a login id against every row, which is what the chat services did,
 * made a teacher a member of whichever group happened to hold a teacher whose
 * `teachers.id` matched their user id, and hid the groups they really were in.
 */
export function isNamedInGroup(
  viewer: GroupViewer,
  members: readonly GroupMemberRef[],
): boolean {
  if (isOffice(viewer.role)) {
    return members.some(
      (m) => m.role === "5" && Number(m.staff_id) === viewer.userId,
    );
  }
  /* Only staff — a teacher, or staff under a written role — can be named in
     a role-2 row, so only they are looked for in one. Every other role — and
     no role at all — is in no group. */
  if (
    (viewer.role !== ROLE.TEACHER && viewer.role !== ROLE.CUSTOM) ||
    viewer.teacherId == null
  ) {
    return false;
  }
  return members.some(
    (m) => m.role !== "5" && Number(m.staff_id) === viewer.teacherId,
  );
}
