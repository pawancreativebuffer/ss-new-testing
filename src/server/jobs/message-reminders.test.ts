import { describe, expect, it } from "vitest";

/**
 * One unread conversation is worth one reminder.
 *
 * The rule the job keeps: a person is nudged once, and nothing more is said
 * until they have actually caught up — not when another twenty minutes pass,
 * and not when a second or a tenth message lands on the same thread. Badgering
 * somebody about a message they already know about is how notifications get
 * turned off altogether.
 */
function shouldRemind(chat: {
  messageCount: number;
  read: number;
  remindedAt: number;
}): boolean {
  if (chat.read >= chat.messageCount) return false;
  return chat.remindedAt <= chat.read;
}

describe("who gets a nudge", () => {
  it("nudges the first time a message goes unread", () => {
    expect(shouldRemind({ messageCount: 7, read: 6, remindedAt: 0 })).toBe(
      true,
    );
  });

  it("says nothing the second time round", () => {
    expect(shouldRemind({ messageCount: 7, read: 6, remindedAt: 7 })).toBe(
      false,
    );
  });

  it("stays quiet when more messages pile up on the same thread", () => {
    expect(shouldRemind({ messageCount: 12, read: 6, remindedAt: 7 })).toBe(
      false,
    );
  });

  it("says nothing at all to somebody who has read the thread", () => {
    expect(shouldRemind({ messageCount: 7, read: 7, remindedAt: 7 })).toBe(
      false,
    );
  });

  it("nudges again only once they have caught up and fallen behind afresh", () => {
    // Read everything (7), then two new messages arrive.
    expect(shouldRemind({ messageCount: 9, read: 7, remindedAt: 7 })).toBe(
      true,
    );
  });
});
