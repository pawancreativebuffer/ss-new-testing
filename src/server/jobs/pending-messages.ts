import "server-only";

/**
 * A push for the messages still waiting to be read.
 *
 * The instant push goes the moment somebody writes, and it is the one that
 * matters. This is the second ask, for the person who glanced at the banner on
 * the way into a classroom and never came back to it: twice a day, one push
 * that says how many are waiting across all their chats.
 *
 * One push, not one per message. Somebody with four unread messages has already
 * had four banners; a fifth saying the same thing four more times is how
 * notifications get turned off altogether. So the chats are counted together
 * and the person is told a number.
 *
 * It reaches both ends: the bell in the portal, where the office works all day,
 * and the phone. It says the number and nothing else — no child's name, no
 * sender, no words from the thread. These are messages about children, read over a shoulder on a
 * school run, and the app itself decides what the reader may see once they open
 * it. The same rule the SMS reminder keeps, for the same reason.
 *
 * An hour after a message lands unread, and once more an hour after that —
 * then nothing more about that message. Two asks are a reminder; a third is
 * nagging, and the badge on the app can do the waiting. A new message starts
 * the two over. The rule is `dueReminderStep`; the marks that keep a push from
 * going twice live on the chat (`pushReminders`).
 *
 * It used to wait three hours and run at noon and five, so a message written
 * at one o'clock was raised at five and one written at half past five waited
 * until the next day. It now runs every ten minutes and each message is raised
 * on its own clock. See `jobs/index.ts`.
 */
import { logger } from "@/lib/logger";
import {
  CHAT_COLLECTION,
  chatsAwaitingReminder,
  markPushReminder,
  type WaitingChat,
} from "@/server/firebase/firestore";
import * as conversationsRepo from "@/server/repositories/conversations.repository";
import {
  PENDING_MESSAGES_KIND,
  supersedePendingReminders,
} from "@/server/repositories/notifications.repository";
import {
  pendingByUser,
  pendingMessageText,
} from "@/features/messaging/lib/pending-count";
import {
  dueReminderStep,
  REMINDER_GAP_MINUTES,
  REMINDER_STEPS,
} from "@/features/messaging/lib/reminder-steps";
import {
  SCREEN,
  screenData,
} from "@/features/notifications/lib/notification-screens";
import { notify } from "@/features/notifications/services/notifications.service";

import type { JobResult } from "./types";

/**
 * How far back a chat is looked at.
 *
 * The second push is due two hours after the message; one more hour covers a
 * run the scheduler missed. Older than that, both pushes have had their chance
 * and the chat is not read at all — Firestore bills every document read.
 */
const WINDOW_MINUTES = REMINDER_GAP_MINUTES * (REMINDER_STEPS + 1);

/**
 * How many people are told in one call.
 *
 * Small enough that a batch which fails takes a handful of people with it
 * rather than a school's worth, large enough that this is not one round trip
 * per parent.
 */
const BATCH_SIZE = 50;

/** The list, cut into pieces of at most `size`. */
function inBatches<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    batches.push(items.slice(i, i + size));
  }
  return batches;
}

export async function runPendingMessages(): Promise<JobResult> {
  const now = Date.now();
  // Nothing is due before a message has waited the first gap.
  const before = new Date(now - REMINDER_GAP_MINUTES * 60_000);
  const after = new Date(now - WINDOW_MINUTES * 60_000);

  const collections = [
    ...new Set([
      CHAT_COLLECTION.conversation(),
      CHAT_COLLECTION.group(),
      CHAT_COLLECTION.staff(),
      CHAT_COLLECTION.staffGroup(),
      CHAT_COLLECTION.admin(),
    ]),
  ];

  const chats: WaitingChat[] = [];
  for (const collection of collections) {
    try {
      chats.push(...(await chatsAwaitingReminder(collection, after, before)));
    } catch (err) {
      /* One collection that will not answer must not cost everybody else
         their reminder. */
      logger.error("[pending-messages] could not read a collection", {
        collection,
        err,
      });
    }
  }

  const current = await narrowToRoster(chats);

  /*
   * Who is due a push this run, and which step of which chat it is for.
   *
   * Somebody is due when a chat they are behind in has reached its next step.
   * The number they are told counts every waiting chat in the window, due or
   * not — it is how many messages are waiting, not how many are being raised.
   */
  const marks = new Map<
    number,
    { chat: WaitingChat; at: number; step: number }[]
  >();
  for (const chat of current) {
    if (chat.last_message_at == null) continue;
    const behind = pendingByUser([chat]);
    for (const userId of behind.keys()) {
      const step = dueReminderStep(
        chat.last_message_at,
        now,
        chat.push_reminded[String(userId)],
      );
      if (step === 0) continue;
      const list = marks.get(userId) ?? [];
      list.push({ chat, at: chat.last_message_at, step });
      marks.set(userId, list);
    }
  }
  const waiting = pendingByUser(current);
  const pending = new Map(
    [...marks.keys()].map((userId) => [userId, waiting.get(userId) ?? 1]),
  );
  if (pending.size === 0) {
    return {
      job: "pending-messages",
      processed: 0,
      details: { chatsChecked: chats.length },
    };
  }

  /*
   * Everybody with the same number is told in one send.
   *
   * The text is the only thing that differs between them, so the people waiting
   * on three messages go together — one call to FCM for each count rather than
   * one for each person.
   */
  const byCount = new Map<number, number[]>();
  for (const [userId, count] of pending) {
    const group = byCount.get(count);
    if (group) group.push(userId);
    else byCount.set(count, [userId]);
  }

  const screen = SCREEN.messages();
  const data = { ...screenData(screen), kind: PENDING_MESSAGES_KIND };

  /*
   * Yesterday's number is let go of before today's is written.
   *
   * This reminder says how things stand, and that stops being true the moment
   * somebody reads a message. One standing row each, replaced every run, rather
   * than a week's worth of rows each claiming a different count.
   */
  try {
    await supersedePendingReminders([...pending.keys()]);
  } catch (err) {
    /* Worth saying, not worth stopping for: an extra row in the list is better
       than nobody being told at all. */
    logger.error("[pending-messages] could not clear the last reminder", {
      err,
    });
  }

  let told = 0;

  for (const [count, userIds] of byCount) {
    const title = pendingMessageText(count);

    /*
     * A few at a time, each batch on its own.
     *
     * `notify` writes a row per person and sends the push afterwards, and it
     * writes them as one all-or-nothing batch — so with every parent in the
     * school on the same count, one refused insert would cost all of them the
     * push as well. In hundreds the batch is the thing that fails; in fifties
     * one bad batch takes fifty people with it and the rest still go.
     */
    for (const batch of inBatches(userIds, BATCH_SIZE)) {
      try {
        await notify({
          receiverUserIds: batch,
          title,
          body: "Open Super School to read them.",
          data,
        });
        told += batch.length;
        await rememberPushes(batch, marks);
      } catch (err) {
        logger.error("[pending-messages] could not tell them", { count, err });
      }
    }
  }

  return {
    job: "pending-messages",
    processed: told,
    details: {
      chatsChecked: chats.length,
      peopleBehind: pending.size,
    },
  };
}

/**
 * Writes down the step each person was just pushed for, chat by chat.
 *
 * Only after the push went: a push that failed leaves its step unmarked, and
 * the next run tries it again. A mark that fails to write is logged and costs
 * at most one repeat of that push.
 */
async function rememberPushes(
  userIds: number[],
  marks: Map<number, { chat: WaitingChat; at: number; step: number }[]>,
): Promise<void> {
  for (const userId of userIds) {
    for (const { chat, at, step } of marks.get(userId) ?? []) {
      try {
        await markPushReminder(chat.collection, chat.doc_id, userId, {
          at,
          step,
        });
      } catch (err) {
        logger.error("[pending-messages] could not mark the push", { err });
      }
    }
  }
}

/**
 * A child's chats, cut down to the people in them today.
 *
 * The reminder reads who is in a chat off the Firestore document, and for a
 * child's group or a family's private thread the only record there is
 * `unreadMessages` — a key for everybody who ever opened it. That is how the
 * teachers the old app had put into office groups, and a parent since unlinked
 * from the child, came to be told "you have 3 pending messages" about a
 * conversation they are no longer part of. Nothing of the message is in the
 * reminder, but being nudged towards a chat is itself telling them it exists.
 *
 * Narrowed, never widened: somebody the roster has but the document does not is
 * left alone, so this cannot start reminding a person who was never reminded.
 * Staff conversations are not a child's and are passed through as they are.
 */
async function narrowToRoster(chats: WaitingChat[]): Promise<WaitingChat[]> {
  const groupCollection = CHAT_COLLECTION.group();
  const privateCollection = CHAT_COLLECTION.conversation();
  /* One run can see the same child's chats more than once; ask once each. */
  const rosters = new Map<
    number,
    Promise<Awaited<ReturnType<typeof conversationsRepo.currentGroupRoster>>>
  >();
  const rosterFor = (groupId: number) => {
    let roster = rosters.get(groupId);
    if (!roster) {
      roster = conversationsRepo.currentGroupRoster(groupId);
      rosters.set(groupId, roster);
    }
    return roster;
  };

  return Promise.all(
    chats.map(async (chat) => {
      if (chat.collection === groupCollection) {
        const group = await conversationsRepo.findGroupByUuid(chat.doc_id);
        if (!group) return { ...chat, user_ids: [] };
        const { all } = await rosterFor(Number(group.id));
        return {
          ...chat,
          user_ids: chat.user_ids.filter((id) => all.includes(id)),
        };
      }
      if (chat.collection === privateCollection) {
        const conv = await conversationsRepo.findConversationByUuid(
          chat.doc_id,
        );
        if (!conv?.group_id) return { ...chat, user_ids: [] };
        const { staff, parents } = await rosterFor(Number(conv.group_id));
        const parentId = conv.parent_id != null ? Number(conv.parent_id) : null;
        const allowed = new Set([
          ...staff,
          ...(parentId != null && parents.includes(parentId) ? [parentId] : []),
        ]);
        return {
          ...chat,
          user_ids: chat.user_ids.filter((id) => allowed.has(id)),
        };
      }
      return chat;
    }),
  );
}
