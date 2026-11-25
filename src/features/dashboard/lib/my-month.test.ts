import { describe, expect, it } from "vitest";

import { myAttendanceMonth } from "./my-month";

/**
 * The bug this covers: a teacher's web dashboard showed the whole staff room's
 * attendance ("0 of 40 signed in") instead of their own month, which is what
 * the phone shows them.
 */
describe("myAttendanceMonth", () => {
  // Thu 1 – Mon 5 October 2026: two weekdays, a weekend, a weekday.
  const days = [
    "2026-10-01",
    "2026-10-02",
    "2026-10-03",
    "2026-10-04",
    "2026-10-05",
  ];

  it("counts weekdays signed in and missed, leaving weekends blank", () => {
    const month = myAttendanceMonth(days, new Set(["2026-10-01"]), null);
    expect(month.present).toBe(1);
    expect(month.missed).toBe(2);
    expect(month.monthly.map((p) => p.absent)).toEqual([0, 1, 0, 0, 1]);
  });

  it("does not hold days before joining against them", () => {
    const month = myAttendanceMonth(days, new Set(), "2026-10-05");
    expect(month.missed).toBe(1);
    expect(month.monthly[0]).toMatchObject({ present: 0, absent: 0 });
  });

  it("counts a day signed in on a weekend as present", () => {
    const month = myAttendanceMonth(days, new Set(["2026-10-03"]), null);
    expect(month.present).toBe(1);
    expect(month.missed).toBe(3);
  });
});
