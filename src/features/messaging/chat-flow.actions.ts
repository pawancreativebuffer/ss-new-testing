"use server";

/**
 * Server actions for the unified chat flow — the same one the mobile app uses.
 *
 * These call the very same services the Bearer API routes call
 * (`chat-list`, `chat-thread`, `chat-participants`), so web and app can never
 * drift: one place decides who may see which chat, and both surfaces ask it.
 * The only difference is how the caller is identified — cookie session here,
 * Bearer token there.
 *
 * The built-in roles are not gated in this file. Every service already scopes
 * by role (an admin sees the school, a teacher their rooms, a parent their own
 * children), and repeating that here would only create a second answer that
 * can disagree with the first.
 *
 * Staff under a written role are the exception: `run` lets them through only
 * as far as their level on Messages reaches — Read to look, Write to send,
 * Admin to broadcast — and the services then scope them to the children their
 * role reaches.
 */
import { ROLE } from "@/config/constants";
import { getCurrentUser, mintApiToken } from "@/server/auth/session";
import { ApiError, fileOrKey } from "@/server/http";
import { can, kidScopeFor } from "@/server/rbac/access";
import { roomKidIdsForTeacherUser } from "@/server/repositories/attendance.repository";
import type { Uploadable } from "@/server/storage";
import { broadcastMessage } from "@/features/conversations/services/conversations.service";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

import {
  listStartableChats,
  type ChatContactRow,
} from "./services/chat-contacts.service";
import {
  latestChatActivity,
  listChats,
  type ChatListResult,
} from "./services/chat-list.service";
import {
  getParticipants,
  type ChatParticipantsResult,
} from "./services/chat-participants.service";
import {
  broadcastToStaff,
  deleteMessage,
  editMessage,
  getThread,
  getThreadHead,
  postMessage,
  reactToMessage,
  type ThreadMessage,
  type ThreadResult,
} from "./services/chat-thread.service";

/**
 * One result shape for every action.
 *
 * Letting a throw reach Next's error boundary leaves the user with nothing but
 * "Something went wrong". The services' own messages (such as "This message is
 * too old to edit") are written for the user, so they are caught here and passed
 * along.
 */
export type ChatActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

async function run<T>(
  fn: (user: AuthUser) => Promise<T>,
  /** What a written role needs on Messages for this action. */
  needed: AccessLevel = "read",
): Promise<ChatActionResult<T>> {
  const user = await getCurrentUser();
  if (!user)
    return {
      ok: false,
      error: "Your session has expired. Please sign in again.",
    };
  if (user.role === ROLE.CUSTOM && !(await can(user, "messages", needed))) {
    return {
      ok: false,
      error:
        needed === "read"
          ? "Your role does not include messages."
          : "Your role can read messages but not send them.",
    };
  }
  try {
    return { ok: true, data: await fn(user) };
  } catch (err) {
    if (err instanceof ApiError) return { ok: false, error: err.message };
    console.error("[chat] action failed", err);
    /**
     * Return the real reason in development.
     *
     * It has to stay hidden in production, where it can leak table names or
     * connection details. But in development "Something went wrong" means
     * walking over to the terminal to find out anything at all, while the
     * browser shows nothing.
     */
    if (process.env.NODE_ENV !== "production") {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

/**
 * The attachment on its way out — the bytes, or a key for one already in S3.
 *
 * The browser stopped posting the file itself: it uploads straight to the
 * bucket, so it can show the progress of a video going up, and sends only
 * `file_key`. This read only ever looked for `file`, so a picture sent from the
 * web was quietly dropped — and a picture sent without a caption came back as
 * "Write a message or attach a file". Both are read now, and an older form that
 * still posts the bytes keeps working unchanged.
 */
async function fileFrom(
  formData: FormData | null | undefined,
): Promise<Uploadable | null> {
  return formData ? fileOrKey(formData, "file") : null;
}

/**
 * A token for the socket.
 *
 * The web session lives in an httpOnly cookie, so browser JS cannot read it,
 * and the socket handshake needs something to send. Same user, same secret, a
 * fresh token — minted here on the server.
 */
export async function socketTokenAction(): Promise<
  ChatActionResult<{ token: string }>
> {
  return run(async (user) => ({ token: await mintApiToken(user) }));
}

export async function chatListAction(): Promise<
  ChatActionResult<ChatListResult>
> {
  return run((user) => listChats(user));
}

/**
 * Only to find out whether anything new arrived in the list.
 *
 * Four or five reads, against about 108 for the full list. The client polls this
 * and asks for the list again only when the answer changes — so it loads only
 * when a message actually arrived.
 */
export async function chatActivityAction(): Promise<
  ChatActionResult<{ latest: string | null }>
> {
  return run(async (user) => ({ latest: await latestChatActivity(user) }));
}

export async function chatThreadAction(
  chat: string,
  before?: string | null,
): Promise<ChatActionResult<ThreadResult>> {
  return run((user) => getThread(chat, user, before ?? null));
}

/**
 * A cheap poll — only to find out whether anything new arrived.
 *
 * Asking for the whole thread is not one document read but about 54. In an open
 * chat most answers are "nothing new", and reading that much for such an answer
 * burns Firestore quota for no return.
 */
export async function chatHeadAction(
  chat: string,
): Promise<
  ChatActionResult<{ message_count: number; last_activity: string | null }>
> {
  return run((user) => getThreadHead(chat, user));
}

export async function chatParticipantsAction(
  chat: string,
): Promise<ChatActionResult<ChatParticipantsResult>> {
  return run((user) => getParticipants(chat, user));
}

export async function startableChatsAction(): Promise<
  ChatActionResult<{ contacts: ChatContactRow[] }>
> {
  /* Starting a chat is writing one. */
  return run((user) => listStartableChats(user), "write");
}

export async function sendChatMessageAction(
  chat: string,
  message: string | null,
  formData?: FormData,
  /** The id of the message being answered — the quote is built on the server. */
  replyTo?: string | null,
): Promise<ChatActionResult<ThreadMessage>> {
  const text = message?.trim() || null;
  const file = await fileFrom(formData);
  if (!text && !file) {
    return { ok: false, error: "Write a message or attach a file." };
  }
  return run(
    (user) => postMessage(chat, user, text, file, replyTo ?? null),
    "write",
  );
}

export async function editChatMessageAction(
  chat: string,
  messageId: string,
  message: string,
): Promise<ChatActionResult<ThreadMessage>> {
  const text = message.trim();
  if (!text) return { ok: false, error: "Write a message." };
  return run((user) => editMessage(chat, user, messageId, text), "write");
}

export async function deleteChatMessageAction(
  chat: string,
  messageId: string,
): Promise<ChatActionResult<ThreadMessage>> {
  return run((user) => deleteMessage(chat, user, messageId), "admin");
}

export async function reactToChatMessageAction(
  chat: string,
  messageId: string,
  emoji: string,
): Promise<ChatActionResult<ThreadMessage>> {
  return run((user) => reactToMessage(chat, user, messageId, emoji), "write");
}

/**
 * One message into many students' group chats.
 *
 * This exists next to the older `broadcastMessageAction` because the two follow
 * different rules for Office. That one is the legacy tab gate, where Office was
 * School-Admin only; the chat flow follows the rule the app already uses —
 * Office is closed to teachers, because office groups hold no teacher members
 * at all, and open to both kinds of admin.
 *
 * A teacher's reach is decided here, never from the request: they can only
 * broadcast to the students in their own rooms.
 */
export async function broadcastToStudentsAction(
  kidIds: number[] | "all",
  chatType: "school" | "office",
  message: string | null,
  formData?: FormData,
): Promise<ChatActionResult<{ sent: number }>> {
  const text = message?.trim() || null;
  const file = await fileFrom(formData);
  if (!text && !file) {
    return { ok: false, error: "Write a message or attach a file." };
  }
  if (Array.isArray(kidIds) && kidIds.length === 0) {
    return { ok: false, error: "Choose at least one student." };
  }

  return run(async (user) => {
    const isTeacher = user.role === ROLE.TEACHER;
    if (isTeacher && chatType === "office") {
      throw new ApiError("Teachers can broadcast to school chats only.", 403);
    }
    /* A written role broadcasts as a teacher does — to the classroom chats —
       and into office chats only with Admin on Messages, as it reads them. */
    if (
      user.role === ROLE.CUSTOM &&
      chatType === "office" &&
      !(await can(user, "messages", "admin"))
    ) {
      throw new ApiError("Your role can broadcast to school chats only.", 403);
    }
    /* A written role reaches the children its role reaches — never the whole
       school by falling past the teacher check. */
    const restrictKidIds = isTeacher
      ? await roomKidIdsForTeacherUser(user.id)
      : user.role === ROLE.CUSTOM
        ? await kidScopeFor(user, "messages")
        : undefined;

    return {
      sent: await broadcastMessage(
        user,
        { chat_type: chatType, kid_ids: kidIds, message: text, file },
        restrictKidIds,
      ),
    };
  }, "write");
}

export async function broadcastToStaffAction(
  targets: string[],
  message: string | null,
  formData?: FormData,
): Promise<ChatActionResult<{ sent: number }>> {
  const text = message?.trim() || null;
  const file = await fileFrom(formData);
  if (!text && !file) {
    return { ok: false, error: "Write a message or attach a file." };
  }
  if (targets.length === 0) {
    return { ok: false, error: "Choose at least one person." };
  }
  return run(async (user) => {
    /* A written role's messages are children's chats; the staff broadcast is
       the office's. */
    if (user.role === ROLE.CUSTOM) {
      throw new ApiError("Only the office can broadcast to staff.", 403);
    }
    return { sent: await broadcastToStaff(user, targets, text, file) };
  }, "admin");
}
