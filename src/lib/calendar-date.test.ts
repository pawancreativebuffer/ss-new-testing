import { describe, expect, it } from "vitest";

import { isCalendarDate } from "./validations";

/**
 * The bug this covers: every attendance read and write took its date through a
 * regex that only counted digits, so `2026-13-45` and `2026-02-30` both passed.
 * The first is not a date and made Prisma throw — a 500 where the caller should
 * have been told which field was wrong; the second is quietly rolled forward to
 * the 1st of March, which is worse, because a day's attendance then belongs to
 * a day nobody asked about.
 */
describe("isCalendarDate", () => {
  it("accepts a day that exists", () => {
    for (const day of ["2026-06-30", "2026-01-01", "2026-12-31"]) {
      expect(isCalendarDate(day)).toBe(true);
    }
  });

  it("refuses a month or a day that cannot be", () => {
    expect(isCalendarDate("2026-13-45")).toBe(false);
    expect(isCalendarDate("2026-00-10")).toBe(false);
    expect(isCalendarDate("2026-06-00")).toBe(false);
    expect(isCalendarDate("2026-06-31")).toBe(false);
  });

  it("refuses the 30th of February rather than reading it as March", () => {
    expect(isCalendarDate("2026-02-30")).toBe(false);
    expect(isCalendarDate("2026-02-29")).toBe(false);
  });

  it("knows a leap year", () => {
    expect(isCalendarDate("2028-02-29")).toBe(true);
    expect(isCalendarDate("2100-02-29")).toBe(false);
  });

  it("refuses anything that is not written as a date", () => {
    for (const value of [
      "yesterday",
      "",
      "2026-6-3",
      "30-06-2026",
      "2026/06/30",
      "2026-06-30T00:00:00",
    ]) {
      expect(isCalendarDate(value)).toBe(false);
    }
  });
});
