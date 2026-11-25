import { describe, expect, it } from "vitest";

import { isoToStoredKey, storedKeyToIso } from "./stored-date";

/**
 * The calendar stores a zero-indexed month, and every row on file is in that
 * shape. The edit form was the one place that did not know it: a day picked in
 * September was written as October, which on the grid reads as a day that never
 * saved.
 */
describe("the calendar's stored dates", () => {
  it("reads a stored key as the day it means", () => {
    expect(storedKeyToIso("2026-04-14")).toBe("2026-05-14");
    expect(storedKeyToIso("2026-00-05")).toBe("2026-01-05");
    expect(storedKeyToIso("2026-11-25")).toBe("2026-12-25");
  });

  it("writes a real date the way the calendar keeps it", () => {
    expect(isoToStoredKey("2026-05-14")).toBe("2026-04-14");
    expect(isoToStoredKey("2026-01-05")).toBe("2026-00-05");
    expect(isoToStoredKey("2026-12-25")).toBe("2026-11-25");
  });

  it("round-trips", () => {
    for (const iso of ["2026-01-01", "2026-09-17", "2026-12-31"]) {
      expect(storedKeyToIso(isoToStoredKey(iso) as string)).toBe(iso);
    }
  });

  it("refuses what is not a date", () => {
    expect(storedKeyToIso("2026-12-14")).toBeNull(); // 12 is not a stored month
    expect(isoToStoredKey("2026-13-01")).toBeNull();
    expect(storedKeyToIso("nonsense")).toBeNull();
  });
});
