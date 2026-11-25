import "server-only";

/**
 * The list behind the "New message" sheet.
 *
 * The chat list and this list are different things: the chat list shows where a
 * conversation has already happened, and this one reaches everywhere a
 * conversation **could** happen. So there is no "must already have a chat
 * document" condition here — otherwise a first conversation with a new student
 * or a new teacher could never be started.
 *
 * Each row's `id` is the same `kind:id` that `/api/messages/thread` understands,
 * so the app has nothing to resolve after a pick.
 */
import { ROLE } from "@/config/constants";
import { uploadUrl } from "@/lib/format";
import { kidScopeFor as roleKidScope } from "@/server/rbac/access";
import * as attendanceRepo from "@/server/repositories/attendance.repository";
import { teacherIdForUser } from "@/server/repositories/incidents.repository";
import * as messagesRepo from "@/server/repositories/messages.repository";
import { listContacts } from "@/features/conversations/services/conversations.service";
import { isNamedInGroup } from "@/features/staff-groups/lib/group-membership";
import { listGroups } from "@/features/staff-groups/services/staff-groups.service";
import type { AuthUser } from "@/types";

import { isStaffMember } from "../lib/chat-membership";
import { listChatContacts } from "./messaging.service";

export interface ChatContactRow {
  /** `staff:777`, `school:164`, `group:11` — the thread endpoint's chat id. */
  id: string;
  name: string;
  /** The small line under a row — "Teacher", "Student · Sunflower Room". */
  role_label: string;
  image_url: string | null;
  is_group: boolean;
}

const MAX_ROWS = 300;

export async function listStartableChats(
  auth: AuthUser,
): Promise<{ contacts: ChatContactRow[] }> {
  const isAdmin = auth.role === ROLE.SCHOOL_ADMIN;
  /* A teacher, or staff under a written role: one line to the office. */
  const staffLine = isStaffMember(auth.role);
  const isStaff = isAdmin || staffLine;

  /**
   * Which kids are visible — a teacher's own rooms, a parent's own children,
   * everything for an admin, and nothing for anyone else.
   *
   * `undefined` means "no restriction", so only an admin gets it. The empty
   * default matters: without it any unknown role would see a list of every
   * child in the school.
   */
  let kidScope: number[] | undefined;
  if (isAdmin) {
    kidScope = undefined;
  } else if (auth.role === ROLE.TEACHER) {
    kidScope = await attendanceRepo.roomKidIdsForTeacherUser(auth.id);
  } else if (auth.role === ROLE.PARENT) {
    const kids = await attendanceRepo.kidsForParent(auth.id);
    kidScope = kids.map((k) => Number(k.id));
  } else if (auth.role === ROLE.CUSTOM) {
    /* Staff under a written role: the children their role reaches. */
    kidScope = await roleKidScope(auth, "messages");
  } else {
    kidScope = [];
  }

  const [school, staffContacts, adminContacts, groups, allTeachers, adminIds] =
    await Promise.all([
      listContacts(
        { page: 1, pageSize: MAX_ROWS, sortDir: "desc", chat_type: "school" },
        auth.id,
        kidScope,
      ),
      isStaff ? listChatContacts(auth, "staff") : Promise.resolve([]),
      isStaff ? listChatContacts(auth, "admin") : Promise.resolve([]),
      isStaff ? listGroups(auth.id) : Promise.resolve([]),
      /* Every teacher, for the office — as the dashboard and the old app
         offer. The chats above reach only teachers somebody has already
         written to, so a new teacher could not be messaged from the app. */
      isAdmin ? messagesRepo.teacherContacts() : Promise.resolve([]),
      staffLine ? messagesRepo.schoolAdminUserIds() : Promise.resolve([]),
    ]);

  /*
   * A teacher's line to the office, even before anybody has used it.
   *
   * It was offered only once a staff chat existed, so a teacher the office had
   * never written to had no way to reach it. Picking it opens the shared chat
   * with every school admin, created on the first message.
   */
  const officeLine =
    staffLine && staffContacts.length === 0 && adminIds.length > 0
      ? [
          {
            id: `staff:${adminIds[0]}`,
            name: "School Admin",
            role_label: "All school admins",
            image_url: null,
            is_group: true,
          },
        ]
      : [];

  /**
   * Only this person's own staff groups — `listGroups` returns all of them (for
   * the dashboard), and listing groups they are not in under "New message"
   * would hand them a way into other people's conversations.
   */
  /* A teacher is named in a member row by their `teachers.id`, an admin by
     their login id — the two number spaces overlap, so each is looked for in
     the rows that can hold it. */
  const groupViewer = {
    role: auth.role,
    userId: auth.id,
    teacherId: staffLine ? await teacherIdForUser(auth.id) : null,
  };
  const myGroups = groups.filter((g) => isNamedInGroup(groupViewer, g.members));

  const kidIds = school.items.map((r) => r.kid_id);
  const roomByKid = await attendanceRepo.roomsForKids(kidIds);

  const contacts: ChatContactRow[] = [
    ...school.items.map((r) => {
      const room = roomByKid.get(r.kid_id)?.room_name;
      return {
        id: `school:${r.kid_id}`,
        name: r.student_name ?? "Student",
        role_label: room ? `Student · ${room}` : "Student",
        image_url: r.student_image_url,
        is_group: true,
      };
    }),
    /**
     * For a teacher this is one shared "School Admin" line.
     *
     * The legacy staff chat document keeps the teacher and every admin in one
     * place — a teacher has no separate chat with an individual admin. So
     * naming one admin here would be a lie: the other three read it too.
     */
    ...staffContacts.map((c) => ({
      id: `staff:${c.user_id}`,
      name: staffLine ? "School Admin" : (c.name ?? "Unknown"),
      role_label: staffLine ? "All school admins" : c.role_name,
      image_url: staffLine ? null : c.image_url,
      is_group: staffLine,
    })),
    ...officeLine,
    // After the existing chats, so a teacher who has one keeps that row.
    ...allTeachers
      .filter((c) => c.user_id !== auth.id)
      .map((c) => ({
        id: `staff:${c.user_id}`,
        name: c.name ?? "Unknown",
        role_label: "Teacher",
        image_url: uploadUrl(c.image),
        is_group: false,
      })),
    ...adminContacts.map((c) => ({
      id: `admin:${c.user_id}`,
      name: c.name ?? "Unknown",
      role_label: c.role_name,
      image_url: c.image_url,
      is_group: false,
    })),
    ...myGroups.map((g) => ({
      id: `group:${g.id}`,
      name: g.name,
      role_label: "Staff group",
      image_url: null,
      is_group: true,
    })),
  ];

  // The same person can appear in both the staff and admin lists — the first
  // occurrence wins, so the name is not shown twice in the sheet.
  const unique = new Map<string, ChatContactRow>();
  for (const c of contacts) {
    if (!unique.has(c.id)) unique.set(c.id, c);
  }

  return {
    contacts: [...unique.values()].sort((a, b) => a.name.localeCompare(b.name)),
  };
}
