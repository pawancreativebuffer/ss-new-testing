"use server";

/**
 * Server actions for the Messaging feature (web UI). Authenticate via the session cookie and
 * enforce the school-portal roles, then delegate to the service. Mirrors the legacy
 * `schoolManagement\MessageController` (CLAUDE.md §6, Phase 7a).
 */
import { redirect } from "next/navigation";

import { ROLE, SCHOOL_PORTAL_ROLES, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { getCurrentUser } from "@/server/auth/session";
import { fileOrKey } from "@/server/http";
import { can } from "@/server/rbac/access";
import type { Uploadable } from "@/server/storage";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

import { sendMessageSchema } from "./schemas";
import {
  getChatThread,
  listChatContacts,
  listContacts,
  markSeen,
  sendChatMessage,
  type ChatAudience,
} from "./services/messaging.service";
import type { ContactItem, MessageItem, Thread } from "./types";

type ActionResult<T = undefined> =
  | { ok: true; data?: T }
  | { ok: false; error: string };

async function requireSchoolUser(
  /** What a written role needs on Messages — Write to send. */
  needed: AccessLevel = "read",
): Promise<AuthUser | null> {
  const user = await getCurrentUser();
  /*
   * No session is not an empty school.
   *
   * The session lasts 540 minutes, so it runs out in the middle of an ordinary
   * afternoon — and every read in this file used to answer the expired one with
   * a tidy nothing: an empty page, an empty list, a count of zero. The roster
   * emptied with the user's own name still in the header, and the office read
   * it as the data being gone. A redirect on the page would not have caught
   * this, because the action runs whether or not a cookie came with it; so the
   * action says where to go. A role that simply has no business here still
   * answers as it did — that is a refusal, not a lost session.
   */
  if (!user) redirect(ROUTES.auth.login);
  /* Staff under a written role message as a teacher does, by their level on
     Messages; which chats they reach is still asked chat by chat. */
  if (user.role === ROLE.CUSTOM)
    return (await can(user, "messages", needed)) ? user : null;
  if (!SCHOOL_PORTAL_ROLES.includes(user.role as Role)) return null;
  return user;
}

/**
 * A file from the form — the bytes, or a key for one already uploaded to S3.
 *
 * The browser uploads straight to the bucket now and sends `<field>_key`; a
 * form that still posts the bytes keeps working unchanged.
 */
async function fileFrom(
  formData: FormData,
  key: string,
): Promise<Uploadable | null> {
  return fileOrKey(formData, key);
}

export async function listContactsAction(
  audience: "all" | "staff" | "admin" = "all",
  search?: string,
): Promise<ContactItem[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  return listContacts(user, search?.trim() || undefined, audience);
}

/** Staff / Admin contact list from Firestore (web Messages tabs). */
export async function listChatContactsAction(
  audience: "staff" | "admin",
  search?: string,
): Promise<ContactItem[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  return listChatContacts(user, audience, search?.trim() || undefined);
}

export async function getChatThreadAction(
  otherId: number,
  audience: ChatAudience = "staff",
): Promise<Thread | null> {
  const user = await requireSchoolUser();
  if (!user) return null;
  return getChatThread(user, otherId, audience);
}

export async function sendMessageAction(
  formData: FormData,
  audience: ChatAudience = "staff",
): Promise<ActionResult<MessageItem>> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: "Your session has expired. Please sign in again.",
    };

  const payload = {
    receiver_id: formData.get("receiver_id"),
    message: formData.get("message"),
  };
  const parsed = sendMessageSchema.safeParse(payload);
  if (!parsed.success)
    return { ok: false, error: "Please check your message and try again." };

  const file = await fileFrom(formData, "file");
  if (!parsed.data.message && !file) {
    return { ok: false, error: "Type a message or attach a file." };
  }
  const data = await sendChatMessage(parsed.data, user, audience, file);
  return { ok: true, data };
}

export async function markSeenAction(fromUserId: number): Promise<void> {
  const user = await requireSchoolUser();
  if (!user) return;
  await markSeen(user.id, fromUserId);
}
