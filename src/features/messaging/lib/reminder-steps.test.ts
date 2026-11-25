import { describe, expect, it } from "vitest";

import { dueReminderStep } from "./reminder-steps";

/**
 * The rule asked for: a message left unread is pushed an hour later, then once
 * more an hour after that, and never again. It used to wait three hours and go
 * out twice a day at fixed times, whenever the message had been written.
 */
const HOUR = 60 * 60_000;
const at = 1_800_000_000_000;

describe("dueReminderStep", () => {
  it("says nothing in the first hour", () => {
    expect(dueReminderStep(at, at + 59 * 60_000, null)).toBe(0);
  });

  it("sends the first push after an hour", () => {
    expect(dueReminderStep(at, at + HOUR, null)).toBe(1);
  });

  it("does not repeat the first push within the second hour", () => {
    expect(dueReminderStep(at, at + 1.5 * HOUR, { at, step: 1 })).toBe(0);
  });

  it("sends the second push an hour after the first", () => {
    expect(dueReminderStep(at, at + 2 * HOUR, { at, step: 1 })).toBe(2);
  });

  it("never sends a third", () => {
    expect(dueReminderStep(at, at + 5 * HOUR, { at, step: 2 })).toBe(0);
  });

  it("starts over for a newer message", () => {
    const later = at + 3 * HOUR;
    expect(dueReminderStep(later, later + HOUR, { at, step: 2 })).toBe(1);
  });

  it("sends one catch-up push, not two, after a missed run", () => {
    expect(dueReminderStep(at, at + 2.5 * HOUR, null)).toBe(2);
  });
});
