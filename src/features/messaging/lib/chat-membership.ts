/**
 * Who may open a chat.
 *
 * Every chat is addressed by a string the app was given — `office:128`,
 * `group:7`, `private:<uuid>`. The thread endpoint took that address, found the
 * document and returned the messages, having asked only whether the caller was
 * signed in. What kept a teacher out of the office chat was the chat list not
 * offering it: the roster decides who is listed, so the row was never there to
 * tap. That is a hidden door, not a locked one — an address typed by hand
 * opened a conversation the caller is not in, and the same address could be
 * posted to.
 *
 * So the question is asked here instead, against the roster the chat itself
 * carries: `group_member` for a child's classroom and office chats, the staff
 * group's members for a staff group, and the parent plus the school side for a
 * private thread.
 *
 * Admins are not in every roster and are meant to see the whole school, which
 * is the one case that answers yes without being a member.
 */
import { ROLE, ROLE_LABEL, type Role } from "@/config/constants";

export interface ChatViewer {
  id: number;
  role: Role | null;
}

/**
 * A member of staff on the school's side of the chats: a teacher, or staff
 * under a written role. Each has the one shared line to the office and sits in
 * the staff groups they were put in — a written role changes which children's
 * chats a person reaches, not that they are staff.
 */
export function isStaffMember(role: number | null | undefined): boolean {
  return role === ROLE.TEACHER || role === ROLE.CUSTOM;
}

/**
 * What a person is called in a chat.
 *
 * Staff under a written role are staff to the people they talk to — a family
 * has no use for "Custom role" — so they read as a teacher does.
 */
export function chatRoleName(role: number | null | undefined): string {
  if (role == null) return "Unknown";
  const shown = role === ROLE.CUSTOM ? ROLE.TEACHER : role;
  return ROLE_LABEL[shown as Role] ?? "Unknown";
}

/** The roles that may read any chat in the school. */
function isAdmin(role: Role | null): boolean {
  return role === ROLE.SCHOOL_ADMIN;
}

/**
 * `true` when this person is in the chat.
 *
 * An empty roster answers no for everybody but an admin. That is deliberate:
 * a chat whose membership we cannot read is not one to hand over on trust, and
 * the callers only ask once they have a roster to ask about.
 */
export function mayOpenChat(viewer: ChatViewer, memberIds: number[]): boolean {
  if (isAdmin(viewer.role)) return true;
  return memberIds.some((id) => Number(id) === viewer.id);
}
