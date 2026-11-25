import { describe, expect, it } from "vitest";

import {
  attendDaysLabel,
  attendsOn,
  formatAttendDays,
  isoWeekday,
  parseAttendDays,
} from "./attend-days";

describe("a student's days", () => {
  it("reads nothing stored as every weekday", () => {
    expect(parseAttendDays(null)).toEqual([1, 2, 3, 4, 5]);
    expect(parseAttendDays("")).toEqual([1, 2, 3, 4, 5]);
    expect(attendDaysLabel(null)).toBe("Every weekday");
  });

  it("reads the days stored, in order, without repeats or weekends", () => {
    expect(parseAttendDays("4,1, 2,2,6,x")).toEqual([1, 2, 4]);
    expect(attendDaysLabel("1,2,3,4")).toBe("Mon, Tue, Wed, Thu");
  });

  it("stores nothing for a full week, and the days otherwise", () => {
    expect(formatAttendDays([5, 4, 3, 2, 1])).toBeNull();
    expect(formatAttendDays([4, 1, 2, 3])).toBe("1,2,3,4");
  });

  it("knows the weekday of a date", () => {
    expect(isoWeekday("2026-11-16")).toBe(1); // a Monday
    expect(isoWeekday("2026-11-20")).toBe(5); // a Friday
    expect(isoWeekday("2026-11-22")).toBe(7); // a Sunday
  });

  it("says whether the student is due in that day", () => {
    expect(attendsOn("1,2,3,4", "2026-11-19")).toBe(true); // Thursday
    expect(attendsOn("1,2,3,4", "2026-11-20")).toBe(false); // Friday
    expect(attendsOn(null, "2026-11-20")).toBe(true);
  });
});
