import { describe, expect, it } from "vitest";

/**
 * One press is one event, however many times it arrives.
 *
 * A pick-up closes the day's session. A copy of that same request a second
 * later finds nothing open — and, read plainly, "nothing open" means a fresh
 * morning, so the school recorded a drop-off for a child who had just been
 * taken home. The app then showed "Pick" again, which is why a parent pressed
 * it a second time and the day ended up in two halves in the records.
 *
 * The rule both services now keep: within a minute of the last close, the
 * request *is* that close.
 */
const WINDOW_SECONDS = 60;

type Day = { openIn: string | null; lastOut: string | null };

function decide(day: Day, now: string): "drop" | "pick" | "repeat-of-pick" {
  if (!day.openIn) {
    if (day.lastOut && seconds(now, day.lastOut) < WINDOW_SECONDS) {
      return "repeat-of-pick";
    }
    return "drop";
  }
  return "pick";
}

const seconds = (a: string, b: string) =>
  Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 1000;

describe("a press that arrives twice", () => {
  it("picks the child up on the first request", () => {
    expect(
      decide(
        { openIn: "2026-09-08T10:00:00Z", lastOut: null },
        "2026-09-08T15:02:00Z",
      ),
    ).toBe("pick");
  });

  it("does not start a new day on the copy a second later", () => {
    expect(
      decide(
        { openIn: null, lastOut: "2026-09-08T15:02:00Z" },
        "2026-09-08T15:02:01Z",
      ),
    ).toBe("repeat-of-pick");
  });

  it("still lets a real second drop-off through later in the day", () => {
    expect(
      decide(
        { openIn: null, lastOut: "2026-09-08T10:12:25Z" },
        "2026-09-08T13:40:00Z",
      ),
    ).toBe("drop");
  });
});
