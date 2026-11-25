import { describe, expect, it } from "vitest";

import {
  pendingByUser,
  pendingMessageText,
  type ChatReadState,
} from "./pending-count";

/**
 * A person is told a number, once.
 *
 * Four unread messages have already cost somebody four banners; the point of
 * the twice-daily push is the one afterwards that says how many are still
 * waiting — counted across every chat they are in, so two threads with two
 * messages each is "4 pending messages" and not two more notifications.
 */
function chat(partial: Partial<ChatReadState>): ChatReadState {
  return {
    user_ids: [],
    sender_id: null,
    message_count: 0,
    unread_messages: {},
    ...partial,
  };
}

describe("how many messages are waiting", () => {
  it("counts what a reader has not caught up with", () => {
    const pending = pendingByUser([
      chat({ user_ids: [7], message_count: 5, unread_messages: { 7: 2 } }),
    ]);
    expect(pending.get(7)).toBe(3);
  });

  it("adds up across every chat the person is in", () => {
    const pending = pendingByUser([
      chat({ user_ids: [7], message_count: 5, unread_messages: { 7: 3 } }),
      chat({ user_ids: [7], message_count: 4, unread_messages: { 7: 2 } }),
    ]);
    expect(pending.get(7)).toBe(4);
  });

  it("says nothing to somebody who is up to date", () => {
    const pending = pendingByUser([
      chat({ user_ids: [7], message_count: 5, unread_messages: { 7: 5 } }),
    ]);
    expect(pending.has(7)).toBe(false);
  });

  it("never counts a thread against the person who wrote last", () => {
    const pending = pendingByUser([
      chat({
        user_ids: [7, 9],
        sender_id: 7,
        message_count: 5,
        unread_messages: { 7: 1, 9: 1 },
      }),
    ]);
    expect(pending.has(7)).toBe(false);
    expect(pending.get(9)).toBe(4);
  });

  /* A thread nobody has opened records no point to count back from, so the
     honest answer is "there is something here", not its whole history. */
  it("counts a thread it has never been opened as one, not all of it", () => {
    const pending = pendingByUser([
      chat({ user_ids: [7], message_count: 850 }),
    ]);
    expect(pending.get(7)).toBe(1);
  });

  it("ignores an empty thread", () => {
    expect(pendingByUser([chat({ user_ids: [7] })]).size).toBe(0);
  });

  it("counts each person in a group for themselves", () => {
    const pending = pendingByUser([
      chat({
        user_ids: [7, 9, 11],
        message_count: 6,
        unread_messages: { 7: 6, 9: 4 },
      }),
    ]);
    expect(pending.has(7)).toBe(false);
    expect(pending.get(9)).toBe(2);
    /* 11 has never opened it — one, not the thread's whole history. */
    expect(pending.get(11)).toBe(1);
  });
});

describe("what the push says", () => {
  it("counts one message as one", () => {
    expect(pendingMessageText(1)).toBe("You have 1 pending message");
  });

  it("counts the rest in the plural", () => {
    expect(pendingMessageText(3)).toBe("You have 3 pending messages");
  });
});
