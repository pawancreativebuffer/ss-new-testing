import { describe, expect, it } from "vitest";

import { schoolToday } from "@/shared/school-day";

import { isNotAfterSchoolToday } from "./validations";

/**
 * The bug this covers: an incident was logged for New Year's Eve, two months
 * ahead — nothing stopped a report of something that had not happened yet.
 */
describe("isNotAfterSchoolToday", () => {
  it("allows today and the past", () => {
    expect(isNotAfterSchoolToday(schoolToday())).toBe(true);
    expect(isNotAfterSchoolToday("2026-01-05")).toBe(true);
  });

  it("refuses a day after today", () => {
    const [y] = schoolToday().split("-").map(Number) as [number];
    expect(isNotAfterSchoolToday(`${y + 1}-01-01`)).toBe(false);
  });

  it("judges only the date part of a timestamp", () => {
    expect(isNotAfterSchoolToday("2026-01-05T23:00:00.000Z")).toBe(true);
  });

  it("leaves an empty or unrecognised value to the field's own rule", () => {
    expect(isNotAfterSchoolToday("")).toBe(true);
    expect(isNotAfterSchoolToday(null)).toBe(true);
    expect(isNotAfterSchoolToday("05/22/2026")).toBe(true);
  });
});
