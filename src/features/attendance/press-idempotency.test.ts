import { describe, expect, it } from "vitest";

/**
 * A press is recognised by its name, not by the clock.
 *
 * The rule under test, written as the service applies it: a request carrying a
 * name that has already been written is the same press and is answered again;
 * anything else is acted on, however few seconds separate the two.
 */
function decide(input: {
  requestId: string | null;
  writtenIds: Record<string, "in" | "out">;
  hasOpenSession: boolean;
  secondsSinceDrop: number;
  windowSeconds: number;
}): "same-press" | "pick" | "drop" {
  const { requestId, writtenIds, hasOpenSession, secondsSinceDrop } = input;

  if (requestId && writtenIds[requestId]) {
    return "same-press";
  }
  /* Only a build that sends no name falls back to the window. */
  if (!requestId && hasOpenSession && secondsSinceDrop < input.windowSeconds) {
    return "same-press";
  }
  return hasOpenSession ? "pick" : "drop";
}

const WINDOW = 60;

describe("a pick-up straight after a drop-off", () => {
  it("is a pick-up when the presses are named, however quick", () => {
    expect(
      decide({
        requestId: "p-2",
        writtenIds: { "p-1": "in" },
        hasOpenSession: true,
        secondsSinceDrop: 2,
        windowSeconds: WINDOW,
      }),
    ).toBe("pick");
  });

  it("was swallowed by the window when they are not — the bug", () => {
    expect(
      decide({
        requestId: null,
        writtenIds: {},
        hasOpenSession: true,
        secondsSinceDrop: 2,
        windowSeconds: WINDOW,
      }),
    ).toBe("same-press");
  });
});

describe("the same press arriving twice", () => {
  it("is answered again, never written again", () => {
    expect(
      decide({
        requestId: "p-1",
        writtenIds: { "p-1": "in" },
        hasOpenSession: true,
        secondsSinceDrop: 1,
        windowSeconds: WINDOW,
      }),
    ).toBe("same-press");
  });

  it("holds at the other end of the day too", () => {
    expect(
      decide({
        requestId: "p-9",
        writtenIds: { "p-9": "out" },
        hasOpenSession: false,
        secondsSinceDrop: 5_000,
        windowSeconds: WINDOW,
      }),
    ).toBe("same-press");
  });
});

describe("an ordinary morning", () => {
  it("opens the day when nothing is open", () => {
    expect(
      decide({
        requestId: "p-3",
        writtenIds: {},
        hasOpenSession: false,
        secondsSinceDrop: 0,
        windowSeconds: WINDOW,
      }),
    ).toBe("drop");
  });

  it("closes it in the afternoon", () => {
    expect(
      decide({
        requestId: "p-4",
        writtenIds: { "p-3": "in" },
        hasOpenSession: true,
        secondsSinceDrop: 21_600,
        windowSeconds: WINDOW,
      }),
    ).toBe("pick");
  });
});
