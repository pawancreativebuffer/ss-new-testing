import { describe, expect, it } from "vitest";

import { cutoffPassed, isWeekend, notArrivedNote } from "./absence-window";

const at = (date: string, hour: number) => ({
  date,
  dateTime: `${date} ${String(hour).padStart(2, "0")}:00:00`,
  hour,
  minute: 0,
});

describe("cutoffPassed", () => {
  it("holds today back until the cutoff hour", () => {
    expect(cutoffPassed(at("2026-09-15", 8), "2026-09-15")).toBe(false);
    expect(cutoffPassed(at("2026-09-15", 9), "2026-09-15")).toBe(false);
  });

  it("lets today through from the cutoff hour onwards", () => {
    expect(cutoffPassed(at("2026-09-15", 10), "2026-09-15")).toBe(true);
    expect(cutoffPassed(at("2026-09-15", 15), "2026-09-15")).toBe(true);
  });

  it("treats a day already gone as entirely past the cutoff", () => {
    expect(cutoffPassed(at("2026-09-15", 6), "2026-09-14")).toBe(true);
  });

  it("never claims a day that has not happened", () => {
    expect(cutoffPassed(at("2026-09-15", 23), "2026-09-16")).toBe(false);
  });

  it("takes the cutoff it is given", () => {
    expect(cutoffPassed(at("2026-09-15", 11), "2026-09-15", 12)).toBe(false);
    expect(cutoffPassed(at("2026-09-15", 12), "2026-09-15", 12)).toBe(true);
  });
});

describe("isWeekend", () => {
  it("knows the two days the school is shut", () => {
    expect(isWeekend("2026-09-12")).toBe(true); // Saturday
    expect(isWeekend("2026-09-13")).toBe(true); // Sunday
    expect(isWeekend("2026-09-14")).toBe(false); // Monday
  });
});

describe("notArrivedNote", () => {
  it("names the hour the school is going by", () => {
    expect(notArrivedNote(10)).toBe("No drop-off recorded by 10:00 AM.");
    expect(notArrivedNote(12)).toBe("No drop-off recorded by 12:00 PM.");
    expect(notArrivedNote(13)).toBe("No drop-off recorded by 1:00 PM.");
  });
});
