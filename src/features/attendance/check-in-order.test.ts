import { describe, expect, it } from "vitest";

/**
 * The order the drop-off decision is made in.
 *
 * Two rules here were being applied in the wrong order, and both showed up as
 * the same complaint — "the pick-up does not work":
 *
 *  - The cut-off hour was asked before the repeat checks, so a collection the
 *    school had already written down, pressed again in the afternoon because
 *    the answer was lost on the way back, came back "Drop-off closes after
 *    10:00 AM" — a refusal about the morning for something nobody was writing.
 *
 *  - An absence row counted as an open session. It carries no times at all, so
 *    the first Drop of a day the child had been marked absent for was read as a
 *    pick-up, and the real collection later found nothing open.
 *
 * `decide` mirrors `studentCheckIn` as it now stands — the same questions in
 * the same order, with the database reads reduced to the facts they return.
 * Written out here because the service itself needs Prisma, S3 and a lock.
 */
type Outcome = "same-press" | "pick" | "drop" | "closed";

interface DayRow {
  intime: string | null;
  outtime: string | null;
  inRequestId?: string | null;
  outRequestId?: string | null;
}

function decide(input: {
  requestId: string | null;
  /** Every type-2 row this child has today, absences included. */
  rows: DayRow[];
  dropOpen: boolean;
}): Outcome {
  const { requestId, rows, dropOpen } = input;

  // A press that has already been written is answered the way it was answered
  // before — first, and whatever the clock says, because nothing is written.
  if (requestId) {
    const already = rows.find(
      (r) => r.inRequestId === requestId || r.outRequestId === requestId,
    );
    if (already) return "same-press";
  }

  // An in-time is what makes a row a session; an absence has neither time.
  const open = rows
    .filter((r) => r.intime !== null && r.outtime === null)
    .at(-1);

  if (!open && !dropOpen) return "closed";
  return open ? "pick" : "drop";
}

const ABSENCE: DayRow = { intime: null, outtime: null };

describe("a press the school has already written", () => {
  it("is answered again after the cut-off, not refused as a late drop-off", () => {
    expect(
      decide({
        requestId: "p-9",
        rows: [{ intime: "09:02", outtime: "15:10", outRequestId: "p-9" }],
        dropOpen: false,
      }),
    ).toBe("same-press");
  });

  it("is answered again while the morning is still open too", () => {
    expect(
      decide({
        requestId: "p-1",
        rows: [{ intime: "09:02", outtime: null, inRequestId: "p-1" }],
        dropOpen: true,
      }),
    ).toBe("same-press");
  });
});

describe("a day the child was marked absent for", () => {
  it("still opens with a drop-off — the absence is not a session", () => {
    expect(decide({ requestId: "p-1", rows: [ABSENCE], dropOpen: true })).toBe(
      "drop",
    );
  });

  it("closes with a pick-up once there is a real session", () => {
    expect(
      decide({
        requestId: "p-2",
        rows: [ABSENCE, { intime: "09:02", outtime: null, inRequestId: "p-1" }],
        dropOpen: false,
      }),
    ).toBe("pick");
  });
});

describe("an ordinary day", () => {
  it("opens in the morning", () => {
    expect(decide({ requestId: "p-1", rows: [], dropOpen: true })).toBe("drop");
  });

  it("refuses a first drop-off after the cut-off", () => {
    expect(decide({ requestId: "p-1", rows: [], dropOpen: false })).toBe(
      "closed",
    );
  });

  it("lets a child be collected at any hour", () => {
    expect(
      decide({
        requestId: "p-2",
        rows: [{ intime: "09:02", outtime: null, inRequestId: "p-1" }],
        dropOpen: false,
      }),
    ).toBe("pick");
  });
});
