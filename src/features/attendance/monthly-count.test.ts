import { describe, expect, it } from "vitest";

/**
 * A day is counted once, however many times the child came and went.
 *
 * The monthly list counted attendance rows, and one day can hold several: a
 * child collected at lunchtime and brought back, or — as the records show — a
 * drop-off that arrived twice. A child who came on three days was reported as
 * four, while the calendar of the same month showed three. Two screens, one
 * question, two answers.
 */
interface Row {
  date: string;
  status: number;
  intime: string | null;
  outtime: string | null;
}

function summarise(rows: Row[]) {
  const present = new Set<string>();
  const absent = new Set<string>();
  for (const row of rows) {
    if (row.status === 1) present.add(row.date);
    if (row.status === 0) absent.add(row.date);
  }
  return {
    days_attended: present.size,
    absent_days: [...absent].filter((day) => !present.has(day)).length,
  };
}

describe("a month of one child's attendance", () => {
  it("counts a day with two sessions as one day", () => {
    const rows: Row[] = [
      {
        date: "2026-09-08",
        status: 1,
        intime: "10:12:23",
        outtime: "10:12:25",
      },
      {
        date: "2026-09-08",
        status: 1,
        intime: "10:13:05",
        outtime: "10:14:27",
      },
      {
        date: "2026-09-09",
        status: 1,
        intime: "09:41:04",
        outtime: "09:42:12",
      },
      {
        date: "2026-09-11",
        status: 1,
        intime: "04:09:22",
        outtime: "04:15:42",
      },
    ];
    expect(summarise(rows).days_attended).toBe(3);
  });

  it("counts each absent day once", () => {
    const rows: Row[] = [
      { date: "2026-09-10", status: 0, intime: null, outtime: null },
      { date: "2026-09-10", status: 0, intime: null, outtime: null },
    ];
    expect(summarise(rows).absent_days).toBe(1);
  });

  it("never calls a day absent when the child also turned up", () => {
    const rows: Row[] = [
      { date: "2026-09-10", status: 0, intime: null, outtime: null },
      {
        date: "2026-09-10",
        status: 1,
        intime: "08:31:00",
        outtime: "15:02:00",
      },
    ];
    expect(summarise(rows)).toEqual({ days_attended: 1, absent_days: 0 });
  });
});
