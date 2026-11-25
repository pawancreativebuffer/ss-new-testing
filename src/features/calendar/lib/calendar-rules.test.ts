import { describe, expect, it } from "vitest";

import {
  calendarProblems,
  daysMarked,
  FIRST_DAY,
  LAST_DAY,
  markOnlyOn,
  outsideSchoolYear,
  schoolYearMonths,
  type MarkedDay,
} from "./calendar-rules";

const SESSION = "2026-2027";
const SEPTEMBER = "2026-09-01";

describe("the year a calendar draws", () => {
  it("runs twelve months from the month school opens", () => {
    const months = schoolYearMonths(SESSION, SEPTEMBER);
    expect(months).toHaveLength(12);
    expect(months[0]).toBe("2026-09");
    expect(months[11]).toBe("2027-08");
  });

  it("falls back to a plain January year when no first day is set", () => {
    expect(schoolYearMonths(SESSION, "")[0]).toBe("2026-01");
  });

  /*
   * The bug as it was reported: two days marked in the builder, one of them
   * never drawn. August is in the grid — but August of the following year, and
   * the day was marked in the August before the year began.
   */
  it("finds the day that has nowhere to be drawn", () => {
    const days: MarkedDay[] = [
      { date: "2026-08-28", types: ["closed"] },
      { date: "2026-09-02", types: ["closed"] },
    ];
    expect(outsideSchoolYear(days, SESSION, SEPTEMBER)).toEqual(["2026-08-28"]);
  });

  it("keeps a day in the second half of the year", () => {
    const days: MarkedDay[] = [{ date: "2027-08-28", types: ["closed"] }];
    expect(outsideSchoolYear(days, SESSION, SEPTEMBER)).toEqual([]);
  });
});

describe("one first day, one last day", () => {
  const twoFirsts: MarkedDay[] = [
    { date: "2026-09-01", types: [FIRST_DAY] },
    { date: "2026-09-08", types: [FIRST_DAY, "closed"] },
  ];

  it("sees a year marked with two first days", () => {
    expect(daysMarked(twoFirsts, FIRST_DAY)).toEqual([
      "2026-09-01",
      "2026-09-08",
    ]);
    expect(calendarProblems(twoFirsts, SESSION, SEPTEMBER)[0]).toContain(
      "one first day of school",
    );
  });

  it("moves the mark rather than adding another", () => {
    const moved = markOnlyOn(twoFirsts, "2026-09-15", FIRST_DAY);
    expect(daysMarked(moved, FIRST_DAY)).toEqual(["2026-09-15"]);
  });

  it("leaves a day's other markings alone when the mark moves off it", () => {
    const moved = markOnlyOn(twoFirsts, "2026-09-15", FIRST_DAY);
    expect(moved.find((d) => d.date === "2026-09-08")?.types).toEqual([
      "closed",
    ]);
  });

  it("drops a day that was only carrying the mark", () => {
    const moved = markOnlyOn(twoFirsts, "2026-09-15", FIRST_DAY);
    expect(moved.some((d) => d.date === "2026-09-01")).toBe(false);
  });

  it("refuses a year that starts and ends on the same morning", () => {
    const days: MarkedDay[] = [
      { date: "2026-09-01", types: [FIRST_DAY, LAST_DAY] },
    ];
    expect(calendarProblems(days, SESSION, SEPTEMBER)[0]).toContain(
      "cannot both be 2026-09-01",
    );
  });

  it("is happy with one of each on different days", () => {
    const days: MarkedDay[] = [
      { date: "2026-09-01", types: [FIRST_DAY] },
      { date: "2027-06-20", types: [LAST_DAY] },
    ];
    expect(calendarProblems(days, SESSION, SEPTEMBER)).toEqual([]);
  });
});
