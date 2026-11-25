/**
 * How many messages are still waiting to be read.
 *
 * The instant push goes the moment somebody writes. This is the arithmetic
 * behind the second ask, an hour later and once more after that: not one more notification per message —
 * somebody with four unread messages has already had four banners — but one
 * that says how many are waiting across every chat they are in.
 *
 * It lives apart from the job that sends it so it can be read and tested on its
 * own: a count that quietly goes wrong would either nag people who are up to
 * date or say nothing to the people who are not.
 */

/** What a chat tells us about who has read how far. */
export interface ChatReadState {
  /** How many messages the thread holds. */
  message_count: number;
  /** Everybody in the thread. */
  user_ids: number[];
  /** Who wrote the last message, if anybody. */
  sender_id: number | null;
  /** How far each person has read, keyed by user id as a string. */
  unread_messages: Record<string, number>;
}

/**
 * The number each person is behind, across all their chats.
 *
 * `message_count` is what the thread holds and `unread_messages[userId]` is how
 * far that person has read, so the difference is what is waiting for them. The
 * writer of the last message is skipped — nobody needs telling about their own
 * words — and a thread somebody has caught up with contributes nothing. Anyone
 * left out of the map has nothing waiting and is not written to.
 */
export function pendingByUser(chats: ChatReadState[]): Map<number, number> {
  const pending = new Map<number, number>();

  for (const chat of chats) {
    if (chat.message_count <= 0) continue;

    for (const userId of chat.user_ids) {
      if (userId === chat.sender_id) continue;

      /*
       * Somebody with no mark in the thread has never opened it.
       *
       * The mark appears when a person writes in a chat or opens it, so for
       * anyone else there is no point to count back from — and counting the
       * whole thread instead says how long the conversation has existed, not
       * what is waiting in it. A parent added to a group with eight hundred
       * messages behind it was told "You have 850 pending messages", which is
       * both alarming and useless. One is the honest answer: there is
       * something here you have not read.
       */
      const mark = chat.unread_messages[String(userId)];
      if (mark == null) {
        pending.set(userId, (pending.get(userId) ?? 0) + 1);
        continue;
      }

      const behind = chat.message_count - Number(mark);
      if (behind <= 0) continue;

      pending.set(userId, (pending.get(userId) ?? 0) + behind);
    }
  }

  return pending;
}

/**
 * What the push says.
 *
 * The count, and nothing that belongs to a child — no name, no sender, no words
 * from the thread. These are messages about children, read over a shoulder on a
 * school run; the app decides what the reader may see once they open it.
 */
export function pendingMessageText(count: number): string {
  return count === 1
    ? "You have 1 pending message"
    : `You have ${count} pending messages`;
}
