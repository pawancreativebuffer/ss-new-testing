import "server-only";

/**
 * Who is in a chat.
 *
 * Each kind of chat is answered from a different place, and this is built from
 * MySQL rather than Firestore on purpose: the Firestore documents for a kid's
 * group and private conversation carry no participant list at all (only the
 * keys of `unreadMessages`), and where one does exist it is a copy that goes
 * stale as the roster changes. The roster lives in MySQL, so the truth does too.
 *
 * There is one exception — the staff/admin 1:1. There Firestore's `user_ids` is
 * the real audience, because legacy staff chat documents bundle the teacher
 * with ALL school admins. Showing "just the two of you" would be wrong: more
 * people read that chat, and the user should know it.
 */
import { ROLE } from "@/config/constants";
import { uploadUrl } from "@/lib/format";
import {
  CHAT_COLLECTION,
  chatParticipantIds,
} from "@/server/firebase/firestore";
import { ApiError } from "@/server/http";
import * as attendanceRepo from "@/server/repositories/attendance.repository";
import * as conversationsRepo from "@/server/repositories/conversations.repository";
import * as messagesRepo from "@/server/repositories/messages.repository";
import * as staffGroupsRepo from "@/server/repositories/staff-groups.repository";
import type { AuthUser } from "@/types";

import { chatRoleName, isStaffMember } from "../lib/chat-membership";
import {
  getThreadDocId,
  groupKid,
  parseChatRef,
  writtenRoleMayOpen,
  type ChatRef,
} from "./chat-thread.service";

export interface ChatParticipant {
  id: number;
  name: string;
  role: number | null;
  /** "Teacher", "Parent", "School Admin". */
  role_label: string;
  image_url: string | null;
  /** This is the viewer themselves — so the list can show "You". */
  is_me: boolean;
  /** The heading this row sits under — "Parents", "Teachers", "Admins". */
  section: string;
  /**
   * The small line under the name — for a parent, their child's room.
   *
   * Without it an admin or teacher sees only a name and cannot tell which room
   * this parent belongs to. `null` on every other role.
   */
  detail: string | null;
  /**
   * The ref of a direct 1:1 chat with this person — what a tap opens.
   *
   * `null` means no direct chat is possible from here: yourself, or a parent
   * whose private chat does not exist yet. The app decides from this whether the
   * row is tappable — who may talk to which role stays decided here.
   */
  chat_key: string | null;
}

export interface ChatParticipantsResult {
  title: string;
  subtitle: string | null;
  is_group: boolean;
  /** The group's own picture (staff group), or the other person's or student's. */
  image_url: string | null;
  kind: ChatRef["kind"];
  /**
   * The kid group's id — needed to make a parent private or public again.
   *
   * `null` when the chat is not tied to a child at all (staff group, 1:1). The
   * app decides from this whether to offer the private option.
   */
  group_id: number | null;
  /** In a kid's chat, their name and room — for the header. */
  student: {
    id: number;
    name: string;
    image_url: string | null;
    room_name: string | null;
  } | null;
  participants: ChatParticipant[];
}

function roleLabel(role: number | null): string {
  return chatRoleName(role);
}

/** Which heading a row falls under — decided by role. */
function sectionFor(role: number | null): string {
  if (role === ROLE.PARENT) return "Parents";
  if (role === ROLE.SCHOOL_ADMIN) return "Admins";
  if (isStaffMember(role)) return "Staff";
  return "Others";
}

const SECTION_ORDER = ["Parents", "Staff", "Admins", "Others"];

function toParticipant(
  p: {
    id: number;
    name: string | null;
    image: string | null;
    role: number | null;
  },
  authId: number,
): ChatParticipant {
  return {
    id: p.id,
    name: p.name?.trim() || "Unknown",
    role: p.role,
    role_label: roleLabel(p.role),
    image_url: uploadUrl(p.image),
    is_me: p.id === authId,
    section: sectionFor(p.role),
    detail: null,
    chat_key: null,
  };
}

/**
 * Which chat a tap on a name opens.
 *
 * Parents need `privateByParent` — a direct chat with them exists only once
 * they have been made private in that group; otherwise the conversation stays
 * in the family group and no separate chat exists.
 */
function withChatKeys(
  list: ChatParticipant[],
  viewer: AuthUser,
  privateByParent?: Map<number, string>,
): ChatParticipant[] {
  // Parents do not start 1:1s themselves — their way in is the group and their
  // own private chat, which the school opens for them.
  if (viewer.role === ROLE.PARENT) return list;

  return list.map((p) => {
    if (p.is_me) return p;

    if (isStaffMember(p.role)) {
      return { ...p, chat_key: `staff:${p.id}` };
    }
    if (p.role === ROLE.SCHOOL_ADMIN) {
      return { ...p, chat_key: `admin:${p.id}` };
    }
    if (p.role === ROLE.PARENT) {
      const uuid = privateByParent?.get(p.id);
      return uuid ? { ...p, chat_key: `private:${uuid}` } : p;
    }
    return p;
  });
}

/**
 * Adds each parent's children's room under their name.
 *
 * One query, for parents only — a room does not answer this question for the
 * other roles ("which room's parent is this"), so they are skipped.
 */
async function withParentRooms(
  list: ChatParticipant[],
): Promise<ChatParticipant[]> {
  const parentIds = list.filter((p) => p.role === ROLE.PARENT).map((p) => p.id);
  if (parentIds.length === 0) return list;

  const rooms = await attendanceRepo.roomNamesForParents(parentIds);
  return list.map((p) => {
    if (p.role !== ROLE.PARENT) return p;
    const names = rooms.get(p.id);
    return names?.length ? { ...p, detail: names.join(", ") } : p;
  });
}

/**
 * The same person can arrive from two places (an admin who is also a parent),
 * and appearing twice looks wrong — the first occurrence wins.
 *
 * The order is section first, then "me", then name. Lifting "me" to the top of
 * the whole list was wrong: it pulled my name out of its own section and built
 * the same heading twice — one for me, one for everyone else. Now I am inside
 * my own section, just at the top of it.
 */
function tidy(list: ChatParticipant[]): ChatParticipant[] {
  const unique = new Map<number, ChatParticipant>();
  for (const p of list) {
    if (!unique.has(p.id)) unique.set(p.id, p);
  }
  return [...unique.values()].sort((a, b) => {
    const sa = SECTION_ORDER.indexOf(a.section);
    const sb = SECTION_ORDER.indexOf(b.section);
    if (sa !== sb) return sa - sb;
    if (a.is_me !== b.is_me) return a.is_me ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

/** Turns a list of ids into full participants. */
async function fromIds(
  ids: number[],
  authId: number,
): Promise<ChatParticipant[]> {
  const users = await messagesRepo.usersByIds(ids);
  return ids
    .map((id) => {
      const u = users.get(id);
      // A user who no longer exists (deleted) is left out of the list.
      if (!u) return null;
      return toParticipant(
        { id, name: u.name, image: u.image, role: u.role },
        authId,
      );
    })
    .filter((p): p is ChatParticipant => p !== null);
}

export async function getParticipants(
  raw: string,
  auth: AuthUser,
): Promise<ChatParticipantsResult> {
  const ref = parseChatRef(raw);

  /* Staff under a written role see who is in a child's chat only within their
     reach. Their staff, office and group chats are asked below, as a
     teacher's are. */
  if (
    auth.role === ROLE.CUSTOM &&
    ["school", "office", "parent", "private"].includes(ref.kind)
  ) {
    let kid: { kidId: number | null; office: boolean } = {
      kidId: null,
      office: false,
    };
    if (ref.kind === "school" || ref.kind === "office") {
      kid = { kidId: Number(ref.id), office: ref.kind === "office" };
    } else if (ref.kind === "parent") {
      kid = await groupKid(Number(ref.id.split(":")[0]));
    } else if (ref.kind === "private") {
      const conv = await conversationsRepo.findConversationByUuid(ref.id);
      kid = await groupKid(
        conv?.group_id != null ? Number(conv.group_id) : null,
      );
    }
    if (!(await writtenRoleMayOpen(auth, kid.kidId, kid.office))) {
      throw new ApiError("You are not in this conversation.", 403);
    }
  }

  // ---- A kid's school / office group ----
  if (ref.kind === "school" || ref.kind === "office") {
    const kidId = Number(ref.id);

    /**
     * Members come from `group_member`, not reassembled from the roster.
     *
     * School and Office are two different groups for the same child and their
     * members differ on purpose: School has the room's teachers, Office only
     * parents and office/admin. Building "parents + room teachers + admins"
     * from the roster made both look identical and put teachers into the Office
     * chat who are not in that conversation at all — and saying who is reading
     * is the most important truth in a chat.
     */
    const group = await conversationsRepo.findGroup(
      kidId,
      ref.kind === "office" ? 2 : 1,
    );

    const [kid, roomName, memberIds, privateRows] = await Promise.all([
      conversationsRepo.findKid(kidId),
      attendanceRepo.roomNameForKid(kidId),
      /* `group_member`, as the note above says — but only the members still
         entitled to be there. On its own it listed the teachers the old app had
         put into office groups, so the "who is reading" screen said teachers
         were in a conversation between a family and the front desk. */
      group
        ? conversationsRepo
            .currentGroupRoster(Number(group.id))
            .then((roster) => new Set(roster.all))
        : Promise.resolve(new Set<number>()),
      group
        ? conversationsRepo.privateConversations(Number(group.id))
        : Promise.resolve([]),
    ]);

    const privateByParent = new Map<number, string>();
    for (const row of privateRows) {
      if (row.parent_id != null && row.conversation_id) {
        privateByParent.set(Number(row.parent_id), row.conversation_id);
      }
    }

    return {
      title: kid?.name?.trim() || "Student",
      subtitle:
        ref.kind === "office" ? "Office messaging" : "Classroom messaging",
      is_group: true,
      image_url: uploadUrl(kid?.image ?? null),
      kind: ref.kind,
      group_id: group ? Number(group.id) : null,
      student: {
        id: kidId,
        name: kid?.name?.trim() || "Student",
        image_url: uploadUrl(kid?.image ?? null),
        room_name: roomName,
      },
      participants: withChatKeys(
        await withParentRooms(tidy(await fromIds([...memberIds], auth.id))),
        auth,
        privateByParent,
      ),
    };
  }

  // ---- Staff group ----
  if (ref.kind === "group") {
    const groupId = Number(ref.id);
    const group = await staffGroupsRepo.findGroup(groupId);
    if (!group)
      throw new ApiError(
        "We could not find that group. It may have been removed.",
        404,
      );

    const byGroup = await staffGroupsRepo.membersForGroups([groupId]);
    const memberIds = (byGroup.get(groupId) ?? []).map((m) => m.staff_id);

    return {
      title: group.name,
      subtitle: "Staff group",
      is_group: true,
      image_url: null,
      kind: ref.kind,
      group_id: null,
      student: null,
      participants: withChatKeys(
        await withParentRooms(tidy(await fromIds(memberIds, auth.id))),
        auth,
      ),
    };
  }

  /**
   * ---- One parent's private conversation ----
   *
   * Both `parent:<groupId>:<parentUserId>` (the tab's address) and
   * `private:<uuid>` (an existing conversation) land here.
   *
   * This is **not** a 1:1: the chat holds that one parent plus the whole school
   * side — every admin and (in a school group) the teachers. Only the other
   * parents are kept out; that is the entire point of split families. The list
   * used to be built from three columns on the `conversations` row
   * (parent/admin/teacher), which showed a single admin and falsely implied
   * nobody else was reading.
   */
  if (ref.kind === "private" || ref.kind === "parent") {
    let groupId: number;
    let parentId: number | null;

    if (ref.kind === "parent") {
      const [rawGroup, rawParent] = ref.id.split(":");
      groupId = Number(rawGroup);
      parentId = Number(rawParent);
      if (!Number.isFinite(groupId) || !Number.isFinite(parentId)) {
        throw new ApiError(
          "We could not tell which chat that was. Please open it again from your messages.",
          422,
        );
      }
    } else {
      const row = await conversationsRepo.findConversationByUuid(ref.id);
      if (!row)
        throw new ApiError(
          "We could not find that conversation. It may have been removed.",
          404,
        );
      groupId = Number(row.group_id);
      parentId = row.parent_id != null ? Number(row.parent_id) : null;
    }

    /* Who is in it today: `group_member` alone listed teachers the old app put
       in office groups, and a parent who has since been unlinked. */
    const roster = await conversationsRepo.currentGroupRoster(groupId);
    const family =
      parentId && roster.parents.includes(parentId) ? [parentId] : [];
    const ids = [...new Set([...family, ...roster.staff])];

    const participants = withChatKeys(
      await withParentRooms(tidy(await fromIds(ids, auth.id))),
      auth,
    );
    const parent = participants.find((p) => p.id === parentId);

    const group = await conversationsRepo.findGroupById(groupId);
    const kid = group?.kid_id
      ? await conversationsRepo.findKid(Number(group.kid_id))
      : null;

    return {
      title: parent?.name ?? "Private chat",
      // Which child this is about — without it an admin sees only a name and
      // cannot tell who the conversation concerns.
      subtitle: kid?.name ? `Private · ${kid.name}` : "Private conversation",
      is_group: true,
      image_url: parent?.image_url ?? null,
      kind: ref.kind,
      group_id: groupId,
      student: null,
      participants,
    };
  }

  // ---- Staff / admin 1:1 ----
  const otherId = Number(ref.id);
  const other = await messagesRepo.findUser(otherId);
  if (!other)
    throw new ApiError(
      "We could not find that account. It may have been removed.",
      404,
    );

  const collection =
    ref.kind === "admin" ? CHAT_COLLECTION.admin() : CHAT_COLLECTION.staff();
  const docId = await getThreadDocId(raw, auth);

  // Firestore's audience is the real one — a legacy staff chat holds every
  // admin too. If the document does not exist yet, it is just these two.
  const ids = docId
    ? [auth.id, ...(await chatParticipantIds(collection, docId))]
    : [auth.id, otherId];

  /**
   * For a teacher this chat is with the whole school office, not one admin.
   *
   * The legacy staff chat document keeps the teacher and every admin in one
   * place. The chat list shows it as "School Admin"; naming a single admin here
   * would give the same chat two different names.
   */
  const asOfficeLine = isStaffMember(auth.role) && ref.kind === "staff";

  return {
    title: asOfficeLine ? "School Admin" : other.name?.trim() || "Unknown",
    subtitle: asOfficeLine ? "All school admins" : roleLabel(other.role),
    is_group: asOfficeLine,
    image_url: asOfficeLine ? null : uploadUrl(other.image),
    kind: ref.kind,
    group_id: null,
    student: null,
    participants: withChatKeys(
      await withParentRooms(tidy(await fromIds(ids, auth.id))),
      auth,
    ),
  };
}
