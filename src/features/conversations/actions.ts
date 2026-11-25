"use server";

/**
 * Server actions for Group Conversations (web UI). Session-authenticated + school-portal gated.
 * Mirrors the legacy `ConversationController` / `ConversationGroupController` (Phase 7b).
 */
import { OFFICE_ROLES, type Role } from "@/config/constants";
import { fileOrKey } from "@/server/http";
import { staffUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import { resolveTeacherKidScope } from "@/server/scope";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

import {
  broadcastSchema,
  contactListQuerySchema,
  conversationTypeSchema,
  studentListQuerySchema,
} from "./schemas";
import {
  broadcastMessage,
  listContacts,
  listStudents,
  openGroup,
  setConversationType,
} from "./services/conversations.service";
import type {
  ChatType,
  ConversationContactRow,
  GroupDetail,
  StudentListItem,
} from "./types";

type ActionResult = { ok: true } | { ok: false; error: string };

/** The screen these actions belong to, for a written role. */
const MESSAGES = "messages";

/** A session with no business writing here — not a lost one. */
const READ_ONLY = "You can read these chats but not send to them.";

async function requireSchoolUser(
  needed: AccessLevel = "read",
): Promise<AuthUser | null> {
  /* Staff — or a written role with `needed` on Messages, the screen these
     classroom chats sit under. No session goes to sign in. */
  return staffUser(MESSAGES, needed);
}

export async function listGroupStudentsAction(
  input: unknown,
): Promise<PageResult<StudentListItem>> {
  const user = await requireSchoolUser();
  if (!user)
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };
  const query = studentListQuerySchema.parse(input ?? {});
  // The New Message picker is teacher-scoped to their room students (legacy `$kids` teacher branch).
  return listStudents(query, await resolveTeacherKidScope(user, MESSAGES));
}

export async function listContactsAction(
  input: unknown,
): Promise<PageResult<ConversationContactRow>> {
  const user = await requireSchoolUser();
  if (!user)
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };
  const query = contactListQuerySchema.parse(input ?? {});
  // Office Messages are the office's (legacy tab gate); fall back to School.
  if (
    query.chat_type === "office" &&
    !OFFICE_ROLES.includes(user.role as Role)
  ) {
    return listContacts({ ...query, chat_type: "school" }, user.id);
  }
  return listContacts(query, user.id);
}

export async function openGroupAction(
  kidId: number,
  chatType: ChatType,
): Promise<GroupDetail | null> {
  const user = await requireSchoolUser();
  if (!user) return null;
  return openGroup(kidId, chatType, user.id);
}

export async function setConversationTypeAction(
  input: unknown,
): Promise<ActionResult> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: READ_ONLY,
    };
  const parsed = conversationTypeSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "Please check the details and try again." };
  // Default the admin side of a private conversation to the acting school user.
  await setConversationType({
    ...parsed.data,
    admin_id: parsed.data.admin_id ?? user.id,
  });
  return { ok: true };
}

/**
 * "New Message" broadcast (legacy `sendMessageBroadcast`): send a message + optional file to one or
 * more students' groups. Accepts `FormData` so the attachment can ride along. Teachers are scoped to
 * their room students and to School groups (Office is the office's only).
 */
export async function broadcastMessageAction(
  formData: FormData,
): Promise<{ ok: true; sent: number } | { ok: false; error: string }> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: READ_ONLY,
    };

  const rawIds = formData.getAll("kid_ids").map(String);
  const kidIds: number[] | "all" = rawIds.includes("all")
    ? "all"
    : rawIds.map(Number).filter((n) => Number.isFinite(n) && n > 0);
  const message = String(formData.get("message") ?? "").trim();
  // Bytes, or a key for a file the browser already put on S3.
  const file = await fileOrKey(formData, "file");

  const parsed = broadcastSchema.safeParse({
    chat_type: formData.get("chat_type") ?? "school",
    has_target: kidIds === "all" || kidIds.length > 0,
    has_content: message.length > 0 || file != null,
  });
  if (!parsed.success)
    return { ok: false, error: "Please check the details and try again." };
  if (!parsed.data.has_target)
    return { ok: false, error: "Choose at least one student." };
  if (!parsed.data.has_content)
    return { ok: false, error: "Type a message or attach a file." };

  // Office broadcasts are the office's only (legacy tab gate); teachers are room-scoped.
  const chatType =
    parsed.data.chat_type === "office" &&
    !OFFICE_ROLES.includes(user.role as Role)
      ? "school"
      : parsed.data.chat_type;
  const scope = await resolveTeacherKidScope(user, MESSAGES);

  const sent = await broadcastMessage(
    user,
    { chat_type: chatType, kid_ids: kidIds, message: message || null, file },
    scope,
  );
  return { ok: true, sent };
}
