import { describe, expect, it } from "vitest";

import { durationMinutes, parseTimeToMinutes, toTimeInputValue } from "./time";

/**
 * `parseTimeToMinutes` underpins payroll and the medication-reminder job. The live DB stores
 * medication times in **mixed** formats ("5:45 AM" and 24-hour "11:29"), so both must parse.
 */
describe("parseTimeToMinutes", () => {
  it("parses 12-hour AM/PM times", () => {
    expect(parseTimeToMinutes("5:45 AM")).toBe(5 * 60 + 45);
    expect(parseTimeToMinutes("2:58 AM")).toBe(2 * 60 + 58);
    expect(parseTimeToMinutes("6:09 PM")).toBe(18 * 60 + 9);
    expect(parseTimeToMinutes("12:30 PM")).toBe(12 * 60 + 30);
    expect(parseTimeToMinutes("12:00 AM")).toBe(0);
    expect(parseTimeToMinutes("12:00 PM")).toBe(12 * 60);
  });

  it("parses 24-hour times", () => {
    expect(parseTimeToMinutes("11:29")).toBe(11 * 60 + 29);
    expect(parseTimeToMinutes("00:00")).toBe(0);
    expect(parseTimeToMinutes("23:59")).toBe(23 * 60 + 59);
  });

  it("rejects invalid input", () => {
    expect(parseTimeToMinutes("")).toBeNull();
    expect(parseTimeToMinutes(null)).toBeNull();
    expect(parseTimeToMinutes("25:00")).toBeNull();
    expect(parseTimeToMinutes("8:60")).toBeNull();
    expect(parseTimeToMinutes("noon")).toBeNull();
    expect(parseTimeToMinutes("13:00 PM")).toBeNull();
  });
});

describe("durationMinutes", () => {
  it("computes a same-day span", () => {
    // 07:50 → 15:50 = 8 hours.
    expect(durationMinutes(7 * 60 + 50, 15 * 60 + 50)).toBe(8 * 60);
  });

  it("wraps past midnight for an overnight shift", () => {
    // 22:00 → 06:00 = 8 hours.
    expect(durationMinutes(22 * 60, 6 * 60)).toBe(8 * 60);
  });
});

/** What `<input type="time">` accepts, from whatever the record wrote. */
describe("toTimeInputValue", () => {
  it("reads the shapes the app and the school use", () => {
    expect(toTimeInputValue("08:30 AM")).toBe("08:30");
    expect(toTimeInputValue("4:05 PM")).toBe("16:05");
    expect(toTimeInputValue("16:05")).toBe("16:05");
    expect(toTimeInputValue("12:00 AM")).toBe("00:00");
    expect(toTimeInputValue("12:00 PM")).toBe("12:00");
  });

  it("gives an empty box for nothing readable", () => {
    for (const value of ["", "N/A", null, undefined]) {
      expect(toTimeInputValue(value)).toBe("");
    }
  });
});
