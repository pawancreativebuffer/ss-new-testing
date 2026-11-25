import "server-only";

/**
 * One chat list, shaped by role.
 *
 * The app shows every chat on a single screen (student groups, private, admin,
 * staff groups, staff 1:1) with filter chips on top. That list is built here,
 * not in the app, for two reasons:
 *
 *  1. Built from separate endpoints, the app would make 4 calls every time the
 *     list opens (CLAUDE.md Rule 6: do not load the server).
 *  2. Who may see which chat is decided by the roster (rooms, kid_parents),
 *     which only the server has. Working that out in the app would one day show
 *     someone else's chat.
 */
import { ROLE } from "@/config/constants";
import {
  CHAT_COLLECTION,
  getChatMeta,
  latestActivityAt,
  type ChatMeta,
} from "@/server/firebase/firestore";
import { can, kidScopeFor as roleKidScope } from "@/server/rbac/access";
import * as attendanceRepo from "@/server/repositories/attendance.repository";
import * as conversationsRepo from "@/server/repositories/conversations.repository";
import { teacherIdForUser } from "@/server/repositories/incidents.repository";
import { listContacts } from "@/features/conversations/services/conversations.service";
import { isNamedInGroup } from "@/features/staff-groups/lib/group-membership";
import { listGroups } from "@/features/staff-groups/services/staff-groups.service";
import type { AuthUser } from "@/types";

import { isStaffMember } from "../lib/chat-membership";
import { listChatContacts } from "./messaging.service";

/** What kind of chat a row is — the filters run off this. */
export type ChatKind =
  | "school"
  | "office"
  | "private"
  | "admin"
  | "group"
  | "staff";

export type ChatStatus = "unread" | "seen" | "delivered" | "none";

export interface ChatListRow {
  /** The list's stable key — `kind:id`. */
  id: string;
  kind: ChatKind;
  title: string;
  image_url: string | null;
  /** The room on student chats — for a teacher's room filter. */
  room_id: number | null;
  room_name: string | null;
  last_message: string | null;
  /** A label such as "Caitlyn Garcia (Admin)". */
  last_sender: string | null;
  last_activity: string | null;
  status: ChatStatus;
  unread_count: number;
  is_group: boolean;
}

export interface ChatListFilter {
  key: string;
  label: string;
}

export interface ChatListResult {
  filters: ChatListFilter[];
  chats: ChatListRow[];
}

/** Chats per page — the list is ordered by activity, so the top ones are what matter. */
const MAX_ROWS = 200;

function senderLabel(name: string | null, role: string | null): string | null {
  if (!name) return null;
  return role ? `${name} (${role})` : name;
}

/** Is `b` newer than `a`? Both may be missing a timestamp. */
function isNewer(a: ChatMeta, b: ChatMeta): boolean {
  const left = a.last_message?.created_at ?? null;
  const right = b.last_message?.created_at ?? null;
  if (!right) return false;
  if (!left) return true;
  return right.localeCompare(left) > 0;
}

/** The roles entitled to the whole school's chats. */
function isAdmin(auth: AuthUser): boolean {
  return auth.role === ROLE.SCHOOL_ADMIN;
}

/**
 * Which kids are visible.
 *
 * A teacher sees only their rooms, a parent only their children, an admin all.
 * `undefined` means no restriction — and it is **only** for admins.
 *
 * The default here used to be `undefined`, so any role not in this list (Kid,
 * Fundraising, Frontend User) got every chat in the school. That kind of
 * mistake is silent: no error, just more data on screen. So the default is now
 * closed — anyone to be granted access has to be written in here.
 */
async function kidScopeFor(auth: AuthUser): Promise<number[] | undefined> {
  if (isAdmin(auth)) {
    return undefined;
  }
  /* Staff under a written role: the children their role reaches on Messages. */
  if (auth.role === ROLE.CUSTOM) {
    return roleKidScope(auth, "messages");
  }
  if (auth.role === ROLE.TEACHER) {
    return attendanceRepo.roomKidIdsForTeacherUser(auth.id);
  }
  if (auth.role === ROLE.PARENT) {
    const kids = await attendanceRepo.kidsForParent(auth.id);
    return kids.map((k) => Number(k.id));
  }
  return [];
}

/** Filter chips per role — a teacher's room chips are built from their own rooms. */
function filtersFor(
  auth: AuthUser,
  rooms: { id: number; name: string }[],
  /** A written role reaches Office chats only with Admin on Messages. */
  officeOk = false,
): ChatListFilter[] {
  const all = { key: "all", label: "All" };

  /**
   * A parent gets the two their child's chats are actually split between.
   *
   * They had none at all, on the reasoning that two or three chats need no
   * filtering. But School and Office are separate conversations with different
   * people in them — the room and the front desk — and side by side in one list
   * there was nothing to tell a parent which was which. The same two words the
   * office sees, so both ends of a conversation call it the same thing.
   *
   * "Private" is deliberately not among them: a private conversation is not a
   * separate list, it is a tab inside the same chat.
   */
  if (auth.role === ROLE.PARENT) {
    return [
      all,
      { key: "school", label: "Classroom" },
      { key: "office", label: "Office" },
    ];
  }
  /* A written role is staff: a teacher's chips, and the office chats when its
     level on Messages is Admin. */
  if (auth.role === ROLE.CUSTOM) {
    return [
      all,
      ...rooms.map((r) => ({ key: `room:${r.id}`, label: r.name })),
      ...(officeOk ? [{ key: "office", label: "Office" }] : []),
      { key: "admin", label: "Admin" },
      { key: "group", label: "Group" },
    ];
  }
  if (auth.role === ROLE.TEACHER) {
    return [
      all,
      ...rooms.map((r) => ({ key: `room:${r.id}`, label: r.name })),
      { key: "admin", label: "Admin" },
      { key: "group", label: "Group" },
    ];
  }
  if (auth.role === ROLE.SCHOOL_ADMIN) {
    /**
     * For admins the student chats are split across two chips.
     *
     * A single "Rooms" chip merged them, while School and Office are separate
     * conversations — different members, different purpose. Both of a child's
     * chats sat next to each other with no way to tell which was which.
     */
    return [
      all,
      { key: "school", label: "Classroom" },
      { key: "office", label: "Office" },
      { key: "admin", label: "Admin" },
      { key: "group", label: "Group" },
      { key: "staff", label: "Staff" },
    ];
  }

  /**
   * Every other role gets only "All".
   *
   * This used to return the admin chips, so any role not in the list (Kid,
   * Fundraising, Frontend User) got the full admin layout. Chips show no data
   * themselves, but they do reveal what exists in the system, and handing that
   * map to the wrong role is not right. Showing less to an unknown role is the
   * safe default.
   */
  return [all];
}

export async function listChats(auth: AuthUser): Promise<ChatListResult> {
  const kidScope = await kidScopeFor(auth);
  const isTeacher = auth.role === ROLE.TEACHER;
  const isParent = auth.role === ROLE.PARENT;
  /* Office chats hold no teachers; a written role reaches them with Admin on
     Messages. */
  const officeOk =
    auth.role === ROLE.CUSTOM
      ? await can(auth, "messages", "admin")
      : !isTeacher;
  /**
   * Staff 1:1, admin 1:1 and staff groups are for school staff only.
   *
   * The condition used to be "is not a parent", which let Kid and the other
   * roles in. Now it is direct: staff only — a written role included.
   */
  const staffLine = isStaffMember(auth.role);
  const isStaff = isAdmin(auth) || staffLine;

  const [school, office, staffContacts, adminContacts, groups] =
    await Promise.all([
      listContacts(
        { page: 1, pageSize: MAX_ROWS, sortDir: "desc", chat_type: "school" },
        auth.id,
        kidScope,
      ),
      /**
       * Teachers do not get office chats.
       *
       * An office group's members are only parents and admins — the same thing
       * the membership showed (13 people in the School group, 6 in Office, and
       * not one teacher). Listing it for a teacher opened the door to a chat
       * they are not in. An empty scope makes the query return nothing — no
       * separate branch, so the type stays intact.
       */
      listContacts(
        { page: 1, pageSize: MAX_ROWS, sortDir: "desc", chat_type: "office" },
        auth.id,
        officeOk ? kidScope : [],
      ),
      // Parents never appear in these lists — the calls are wasted on them.
      isStaff ? listChatContacts(auth, "staff") : Promise.resolve([]),
      isStaff ? listChatContacts(auth, "admin") : Promise.resolve([]),
      isStaff ? listGroups(auth.id) : Promise.resolve([]),
    ]);

  /**
   * Only the staff groups this person is actually in.
   *
   * `listGroups` returns every group — right for the dashboard, where an admin
   * manages all of them. In the chat list that was wrong: a teacher was shown a
   * group they are not in, and could open it and read other people's messages.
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

  const kidIds = [
    ...new Set([
      ...school.items.map((r) => r.kid_id),
      ...office.items.map((r) => r.kid_id),
    ]),
  ];
  const roomByKid = await attendanceRepo.roomsForKids(kidIds);

  /**
   * What a parent's rows are called.
   *
   * For a parent these chats are not about the child but about two doors into
   * the school — one to the teachers, one to the office. The child's name says
   * nothing there (it is their own child) and makes both rows look alike. For
   * every other role the name is the identifier — they have dozens of rows.
   *
   * With more than one child the name comes back, otherwise "Classroom
   * Messaging" would appear twice with no way to tell which child it is.
   */
  const manyKids =
    new Set(school.items.map((r) => r.kid_id)).size +
      new Set(office.items.map((r) => r.kid_id)).size >
    2;

  const titleFor = (kind: "school" | "office", studentName: string): string => {
    if (auth.role !== ROLE.PARENT) return studentName;
    const label =
      kind === "office" ? "Office Messaging" : "Classroom Messaging";
    return manyKids ? `${label} · ${studentName}` : label;
  };

  /**
   * A student's private parent threads, folded into that student's row.
   *
   * Those threads are tabs inside the row, not rows of their own, so a message
   * arriving in one of them has to light the row itself — otherwise the list
   * stays quiet while there is unread mail one tap away, and the preview shows
   * an older group message as the latest.
   *
   * A parent only ever counts their own thread. Staff count them all, which is
   * the same set they can open from inside the chat.
   *
   * The cost is one Firestore read per private conversation of the listed kids —
   * these documents exist only once someone has actually written privately, so
   * for most schools this adds a handful of reads to the whole list.
   */
  const privateExtras = async (
    kind: "school" | "office",
    rows: typeof school.items,
  ): Promise<Map<number, { unread: number; meta: ChatMeta | null }>> => {
    const out = new Map<number, { unread: number; meta: ChatMeta | null }>();
    const ids = rows.filter((r) => r.group_uuid).map((r) => r.kid_id);
    if (ids.length === 0) return out;

    const convs = await conversationsRepo.privateConversationsForKids(
      ids,
      kind === "office" ? 2 : 1,
    );
    const mine = isParent
      ? convs.filter((c) => c.parent_id === auth.id)
      : convs;
    if (mine.length === 0) return out;

    const collection = CHAT_COLLECTION.conversation();
    const metas = await Promise.all(
      mine.map((c) => getChatMeta(collection, c.conversation_id)),
    );

    mine.forEach((c, i) => {
      const meta = metas[i];
      if (!meta) return;
      const unread = Math.max(
        meta.message_count - (meta.unread_messages[String(auth.id)] ?? 0),
        0,
      );
      const prev = out.get(c.kid_id);
      // Keep whichever of the two private threads spoke last.
      const newest = prev?.meta && !isNewer(prev.meta, meta) ? prev.meta : meta;
      out.set(c.kid_id, {
        unread: (prev?.unread ?? 0) + unread,
        meta: newest,
      });
    });
    return out;
  };

  const [schoolExtras, officeExtras] = await Promise.all([
    privateExtras("school", school.items),
    privateExtras("office", office.items),
  ]);

  const fromGroups = (
    rows: typeof school.items,
    kind: "school" | "office",
  ): ChatListRow[] =>
    rows
      /**
       * A child with no group yet is still listed — for their own parent.
       *
       * These groups are created on first open, so a student nobody had opened
       * from the school's Conversations screen had none, and dropping them here
       * left their parent with an empty Messages screen and no way in. Staff see
       * a roster of every student elsewhere, so for them the empty rows would be
       * noise rather than help.
       */
      .filter((r) => r.group_uuid || isParent)
      .map((r) => {
        const room = roomByKid.get(r.kid_id);
        const extra = (kind === "office" ? officeExtras : schoolExtras).get(
          r.kid_id,
        );
        const last = extra?.meta?.last_message ?? null;
        // The private thread only takes over the preview when it is genuinely
        // the newer one — otherwise the row would go backwards in time.
        const privateIsNewer =
          last?.created_at != null &&
          (r.last_activity == null ||
            last.created_at.localeCompare(r.last_activity) > 0);
        const unread = r.unread_count + (extra?.unread ?? 0);

        return {
          id: `${kind}:${r.kid_id}`,
          kind,
          title: titleFor(kind, r.student_name ?? "Student"),
          image_url: r.student_image_url,
          room_id: room?.room_id ?? null,
          room_name: room?.room_name ?? null,
          last_message: privateIsNewer
            ? (last?.message ?? (last?.file_url ? "Media File" : null))
            : r.last_message,
          last_sender: privateIsNewer
            ? senderLabel(last?.sender_name ?? null, null)
            : senderLabel(r.last_sender_name, r.last_sender_role),
          last_activity: privateIsNewer
            ? (last?.created_at ?? r.last_activity)
            : r.last_activity,
          // Unread anywhere inside the row — the group or any private tab.
          status: unread > 0 ? "unread" : r.status,
          unread_count: unread,
          is_group: true,
        };
      });

  const fromContacts = (
    rows: Awaited<ReturnType<typeof listChatContacts>>,
    kind: "staff" | "admin",
  ): ChatListRow[] =>
    rows.map((c) => ({
      id: `${kind}:${c.user_id}`,
      kind,
      title: c.name ?? "Unknown",
      image_url: c.image_url,
      room_id: null,
      room_name: null,
      last_message: c.last_message,
      last_sender: senderLabel(c.last_sender_name, c.last_sender_label),
      last_activity: c.last_message_at,
      status: c.status,
      unread_count: c.unseen_count,
      is_group: false,
    }));

  /**
   * For a teacher the staff chat is the "Admin" chat, not one named admin.
   *
   * The legacy staff chat document keeps the teacher and ALL school admins in
   * one place — a teacher has a single line to the school office. Showing that
   * row under one admin's name was wrong twice over: the name lied (the other
   * three admins read it too), and the "Admin" chip stayed empty because the
   * row was counted as kind `staff`.
   *
   * The `staff:<adminId>` ref is unchanged — it still opens that same bundled
   * document. Only the name and the kind are corrected.
   */
  const staffRows = fromContacts(staffContacts, "staff").map((row) =>
    staffLine
      ? {
          ...row,
          kind: "admin" as const,
          title: "School Admin",
          is_group: true,
        }
      : row,
  );

  const chats: ChatListRow[] = [
    ...fromGroups(school.items, "school"),
    ...fromGroups(office.items, "office"),
    ...staffRows,
    ...fromContacts(adminContacts, "admin"),
    ...myGroups.map((g) => ({
      id: `group:${g.id}`,
      kind: "group" as const,
      title: g.name,
      image_url: null,
      room_id: null,
      room_name: null,
      last_message: g.last_message,
      last_sender: senderLabel(g.last_sender_name, g.last_sender_label),
      last_activity: g.last_activity,
      status: g.status,
      unread_count: g.unread_count,
      is_group: true,
    })),
  ];

  // Most recent first; chats with no messages go below, ordered by name.
  chats.sort((a, b) => {
    if (a.last_activity && b.last_activity) {
      return b.last_activity.localeCompare(a.last_activity);
    }
    if (a.last_activity) return -1;
    if (b.last_activity) return 1;
    return a.title.localeCompare(b.title);
  });

  const rooms = [
    ...new Map(
      chats
        .filter((c) => c.room_id != null && c.room_name)
        .map((c) => [c.room_id as number, c.room_name as string]),
    ),
  ].map(([id, name]) => ({ id, name }));

  return { filters: filtersFor(auth, rooms, officeOk), chats };
}

/**
 * "Has anything new arrived since last time?" — without reading the whole list.
 *
 * It reads only the newest document in each collection (`limit(1)`), so 4-5
 * reads in total, where the full list is ~108. This is what a check asks now;
 * the list is refetched only when the answer is yes.
 *
 * Without it every check re-read the whole list, changed or not. One user, one
 * open screen, a 10-second poll = ~39,000 reads/hour — Firestore's entire free
 * daily quota in an hour. All of it spent on an answer that is "nothing new"
 * 99% of the time.
 *
 * The proper fix is `onSnapshot` listeners (they charge only for changed
 * documents), but those need Firebase Auth in the browser. This is just as
 * cheap and needs no new setup.
 */
export async function latestChatActivity(
  auth: AuthUser,
): Promise<string | null> {
  const isStaff = isAdmin(auth) || isStaffMember(auth.role);

  const collections = [
    CHAT_COLLECTION.group(),
    ...(isStaff
      ? [
          CHAT_COLLECTION.staff(),
          CHAT_COLLECTION.admin(),
          CHAT_COLLECTION.staffGroup(),
        ]
      : [CHAT_COLLECTION.conversation()]),
  ];

  const stamps = await Promise.all(collections.map(latestActivityAt));
  // Whichever is newest — anything in any collection means the list changed.
  return (
    stamps
      .filter((s): s is string => Boolean(s))
      .sort()
      .pop() ?? null
  );
}
