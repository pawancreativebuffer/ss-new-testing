import "server-only";

/**
 * Which chats a user belongs to — ids only, no previews.
 *
 * This is deliberately not a duplicate of `listChats`. That builds the full list
 * (last message, unread, image) and reads every chat's Firestore document to do
 * it — about 108 reads. The question here is different: "which chats may this
 * person look into?" The answer lives entirely in MySQL (rooms, kid_parents,
 * staff groups), so this costs **no Firestore reads at all**.
 *
 * The socket server asks this. That keeps permissions in one place — if the
 * socket worked it out itself, one day it would diverge from `listChats` and
 * hand someone a chat that does not even appear in their own list.
 */
import { ROLE } from "@/config/constants";
import { can, kidScopeFor } from "@/server/rbac/access";
import * as attendanceRepo from "@/server/repositories/attendance.repository";
import * as conversationsRepo from "@/server/repositories/conversations.repository";
import { teacherIdForUser } from "@/server/repositories/incidents.repository";
import * as messagesRepo from "@/server/repositories/messages.repository";
import { isNamedInGroup } from "@/features/staff-groups/lib/group-membership";
import { listGroups } from "@/features/staff-groups/services/staff-groups.service";
import type { AuthUser } from "@/types";

import { isStaffMember } from "../lib/chat-membership";

function isAdmin(auth: AuthUser): boolean {
  return auth.role === ROLE.SCHOOL_ADMIN;
}

export async function allowedChatRefs(auth: AuthUser): Promise<string[]> {
  const refs = new Set<string>();
  const isTeacher = auth.role === ROLE.TEACHER;
  const isParent = auth.role === ROLE.PARENT;
  const isWritten = auth.role === ROLE.CUSTOM;
  /* Office groups hold no teachers; a written role reaches them with Admin on
     Messages, as its chat list does. */
  const officeOk = isWritten
    ? await can(auth, "messages", "admin")
    : !isTeacher;

  /**
   * Which children — the same scope the chat list uses.
   *
   * The default is empty, not `undefined`. A role not listed here (Kid,
   * Fundraising) gets nothing. It used to be the other way round, which let a
   * Kid-role login read every chat in the school.
   */
  let kidIds: number[] = [];
  if (isAdmin(auth)) {
    kidIds = await conversationsRepo.activeAssignedKidIds();
  } else if (isTeacher) {
    kidIds = await attendanceRepo.roomKidIdsForTeacherUser(auth.id);
  } else if (isParent) {
    const kids = await attendanceRepo.kidsForParent(auth.id);
    kidIds = kids.map((k) => Number(k.id));
  } else if (isWritten && (await can(auth, "messages", "read"))) {
    /* Staff under a written role: the children their role reaches there. */
    kidIds =
      (await kidScopeFor(auth, "messages")) ??
      (await conversationsRepo.activeAssignedKidIds());
  }

  for (const kidId of kidIds) {
    refs.add(`school:${kidId}`);
    // Office groups have no teacher members, so handing them that ref would be wrong.
    if (officeOk) refs.add(`office:${kidId}`);
  }

  // The parent's own private thread — never another parent's.
  if (isParent) {
    for (const kidId of kidIds) {
      for (const type of [1, 2]) {
        const group = await conversationsRepo.findGroup(kidId, type);
        if (group) refs.add(`parent:${Number(group.id)}:${auth.id}`);
      }
    }
  }

  const staffLine =
    isTeacher || (isWritten && (await can(auth, "messages", "read")));
  if (isAdmin(auth) || staffLine) {
    // Staff and admin 1:1 chats this person is allowed to open.
    const [staff, admins, groups] = await Promise.all([
      messagesRepo.teacherContacts(),
      messagesRepo.adminContacts(),
      listGroups(auth.id),
    ]);
    for (const c of staff) {
      if (c.user_id !== auth.id) refs.add(`staff:${c.user_id}`);
    }
    for (const c of admins) {
      if (c.user_id !== auth.id) refs.add(`admin:${c.user_id}`);
    }
    // Only groups this person is actually a member of.
    /* A teacher is named in a member row by their `teachers.id`, an admin by
     their login id — the two number spaces overlap, so each is looked for in
     the rows that can hold it. */
    const groupViewer = {
      role: auth.role,
      userId: auth.id,
      teacherId: isStaffMember(auth.role)
        ? await teacherIdForUser(auth.id)
        : null,
    };
    for (const g of groups) {
      if (isNamedInGroup(groupViewer, g.members)) {
        refs.add(`group:${g.id}`);
      }
    }
  }

  return [...refs];
}
