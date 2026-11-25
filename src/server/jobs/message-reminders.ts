import "server-only";

/**
 * A text message for a message nobody has opened.
 *
 * The push goes out the moment somebody writes — that is the app's job and it
 * is instant. This is the other thing: a parent who does not open the app, or
 * has notifications switched off, or simply missed the banner while holding a
 * child's hand. Twenty minutes later the school sends them an ordinary SMS,
 * which reaches a phone whatever it is doing.
 *
 * It never says what. The reminder carries no name and no words from the
 * thread — these are messages about children, read over somebody's shoulder on
 * a school run — so it says only that there is a message, and the app itself
 * decides what the reader is allowed to see once they open it.
 *
 * Told once, and once only. The marker on the chat remembers where each person
 * was when they were nudged, and nothing more is said until they have actually
 * caught up — not when the twenty minutes pass again, and not when a second or
 * a tenth message lands on the same thread. One unread conversation is worth
 * one reminder; after that the badge on the app can do the waiting.
 * Run every five minutes.
 */
import { logger } from "@/lib/logger";
import {
  CHAT_COLLECTION,
  chatsAwaitingReminder,
  markChatReminded,
} from "@/server/firebase/firestore";
import {
  canSendSms,
  sendSms,
  toE164,
} from "@/server/integrations/twilio/client";
import * as recipients from "@/server/repositories/recipients.repository";

import type { JobResult } from "./types";

/** How long a message waits before the reminder goes out. */
const QUIET_MINUTES = 20;
/**
 * How far back to look.
 *
 * Long enough that a run which fails, or a deploy in the middle of the day,
 * does not lose the reminders it owed; short enough that yesterday's unread
 * thread is not raised again this morning as though it were new.
 */
const WINDOW_HOURS = 6;

/** What the text says. Deliberately nothing about who wrote, or what. */
const SMS_BODY =
  "You have an unread message in Super School. Open the app to read it.";

export async function runMessageReminders(): Promise<JobResult> {
  if (!canSendSms()) {
    return {
      job: "message-reminders",
      processed: 0,
      details: { skipped: "SMS is not configured" },
    };
  }

  const now = Date.now();
  const before = new Date(now - QUIET_MINUTES * 60_000);
  const after = new Date(now - WINDOW_HOURS * 60 * 60_000);

  const collections = [
    CHAT_COLLECTION.conversation(),
    CHAT_COLLECTION.group(),
    CHAT_COLLECTION.staff(),
    CHAT_COLLECTION.staffGroup(),
    CHAT_COLLECTION.admin(),
  ];

  let told = 0;
  let chats = 0;

  for (const collection of [...new Set(collections)]) {
    let waiting;
    try {
      waiting = await chatsAwaitingReminder(collection, after, before);
    } catch (err) {
      logger.error("[message-reminders] could not read a collection", {
        collection,
        err,
      });
      continue;
    }

    /* Everybody's number in one question rather than one per person. */
    const phones = await recipients.userPhonesByIds(
      waiting.flatMap((chat) => chat.user_ids),
    );

    for (const chat of waiting) {
      if (chat.message_count === 0) continue;
      chats += 1;

      for (const userId of chat.user_ids) {
        /* The writer knows what they wrote. */
        if (userId === chat.sender_id) continue;

        const read = Number(chat.unread_messages[String(userId)] ?? 0);
        if (read >= chat.message_count) continue;

        /*
         * A reminder is already standing.
         *
         * Told at message 7 and still read only 5: whether the thread has since
         * grown to 9 makes no difference — they know something is waiting, and
         * saying it again is nagging. The marker only stops mattering once they
         * have read past it, which is when the conversation is genuinely new
         * again.
         */
        const toldAt = Number(chat.reminded[String(userId)] ?? 0);
        if (toldAt > read) continue;

        const phone = phones.get(userId);
        if (!phone) continue;

        const sent = await sendSms(toE164(phone), SMS_BODY);
        if (!sent.ok) {
          logger.error("[message-reminders] could not text", {
            chat: chat.doc_id,
            userId,
            error: sent.error,
          });
          continue;
        }

        /* Written only after the message actually went: a failed send must be
           allowed to be tried again on the next run. */
        try {
          await markChatReminded(
            chat.collection,
            chat.doc_id,
            userId,
            chat.message_count,
          );
        } catch (err) {
          logger.error("[message-reminders] could not mark the chat", {
            chat: chat.doc_id,
            userId,
            err,
          });
        }
        told += 1;
      }
    }
  }

  return {
    job: "message-reminders",
    processed: told,
    details: { chatsChecked: chats, quietMinutes: QUIET_MINUTES },
  };
}
