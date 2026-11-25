import "server-only";

import { markChatSeen } from "@/server/firebase/firestore";
import { markChatNotificationsSeen } from "@/server/repositories/notifications.repository";
import { MESSAGE_KIND } from "@/features/messaging/lib/message-notification";
import {
  screenData,
  type NotificationScreen,
} from "@/features/notifications/lib/notification-screens";
import { notify } from "@/features/notifications/services/notifications.service";

/**
 * A new chat message, told to the people in the chat.
 *
 * It used to be a push and nothing else, so a message never appeared in the
 * bell on the web or in the app — somebody who missed the banner had only the
 * unread badge to find it by. `notify` writes the bell row and sends the same
 * push as before, so nobody is pushed twice. The row is tagged with the chat it
 * belongs to, so reading the chat clears it from the bell (`seenChat`).
 */
export async function notifyChatMessage(params: {
  receiverIds: number[];
  title: string | null | undefined;
  body: string;
  screen: NotificationScreen;
  senderId: number;
  /** The chat's Firestore document id. */
  docId: string | null | undefined;
}): Promise<void> {
  if (params.receiverIds.length === 0) return;
  await notify({
    receiverUserIds: params.receiverIds,
    title: params.title?.trim() || "New message",
    body: params.body,
    data: {
      ...screenData(params.screen),
      kind: MESSAGE_KIND,
      ...(params.docId ? { chat: params.docId } : {}),
    },
    senderUserId: params.senderId,
  });
}

/**
 * Marks a chat read for this person, and the bell's message rows for it with
 * it — a message read in the chat is not still waiting in the bell.
 */
export async function seenChat(
  collection: string,
  docId: string,
  userId: number,
): Promise<void> {
  await markChatSeen(collection, docId, userId);
  try {
    await markChatNotificationsSeen(userId, docId);
  } catch (err) {
    console.error("[chat] could not clear the bell for a read chat", err);
  }
}
