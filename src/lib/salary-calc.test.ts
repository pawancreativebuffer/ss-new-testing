import { describe, expect, it } from "vitest";

import { calculateSalaryDay, weekdaysInMonth } from "./salary-calc";

/** Weekday counts drive the Monthly per-day pay rate (legacy weekend-excluded CarbonPeriod). */
describe("weekdaysInMonth", () => {
  it("counts Mon–Fri days", () => {
    // January 2026: 31 days, Saturdays 3/10/17/24/31 + Sundays 4/11/18/25 = 9 weekend days.
    expect(weekdaysInMonth("2026-01-15")).toBe(22);
    // February 2026 (28 days): 8 weekend days → 20 weekdays.
    expect(weekdaysInMonth("2026-02-10")).toBe(20);
  });
});

/** A representative Hourly day: on-time in, completed shift, no overtime. */
describe("calculateSalaryDay (Hourly)", () => {
  const base = {
    date: "2026-01-15",
    startTime: "08:00",
    endTime: "16:00",
    shiftHours: 8,
    salary: 60, // $60/hr → $1/min
    salaryType: "Hourly" as const,
    holidays: 0,
  };

  it("marks an on-time arrival", () => {
    const r = calculateSalaryDay({
      ...base,
      intime: "2026-01-15 08:00:00",
      outtime: "2026-01-15 16:00:00",
      spentMinutes: 480,
    });
    expect(r.instatus).toBe("On-Time");
    expect(r.timestatus).toBe("Completed");
    // 480 regular minutes × ($60/60) = $480 for the day.
    expect(r.todaySalary).toBeCloseTo(480, 2);
    expect(r.overtimeSalary).toBe(0);
  });

  /*
   * The school's own question: were the hours worked?
   *
   * A late arrival used to make the whole day Not Completed even when the
   * person stayed past the end and worked more than the shift. Late is still
   * said, in the column that says it.
   */
  it("counts a late arrival's day as completed once the hours are in", () => {
    const r = calculateSalaryDay({
      ...base,
      intime: "2026-01-15 08:20:00",
      outtime: "2026-01-15 16:50:00",
      spentMinutes: 510,
    });
    expect(r.instatus).toBe("Late");
    expect(r.timestatus).toBe("Completed");
    expect(r.overtimeMinutes).toBe(30);
  });

  it("still says Not Completed when the hours are short", () => {
    const r = calculateSalaryDay({
      ...base,
      intime: "2026-01-15 08:00:00",
      outtime: "2026-01-15 14:00:00",
      spentMinutes: 360,
    });
    expect(r.timestatus).toBe("Not Completed");
  });

  it("counts a full day that ended early — the minutes are what matter", () => {
    const r = calculateSalaryDay({
      ...base,
      intime: "2026-01-15 06:00:00",
      outtime: "2026-01-15 14:00:00",
      spentMinutes: 480,
    });
    expect(r.outstatus).toBe("Early");
    expect(r.timestatus).toBe("Completed");
  });

  it("flags a late arrival with the magnitude", () => {
    const r = calculateSalaryDay({
      ...base,
      intime: "2026-01-15 08:30:00",
      outtime: "2026-01-15 16:00:00",
      spentMinutes: 450,
    });
    expect(r.instatus).toBe("Late");
    expect(r.instatusDetail).toBe("30m");
  });
});

/**
 * Bad data must not read as an answer.
 *
 * Both of these used to leave the payroll page showing a number nobody could
 * act on — $0.00 for a day that was worked, or "$NaN" — with nothing said about
 * why.
 */
describe("calculateSalaryDay (unusable inputs)", () => {
  const monthly = {
    date: "2026-01-15",
    startTime: "08:00",
    endTime: "16:00",
    shiftHours: 8,
    salary: 4400, // 22 weekdays × 8h → $25/hr
    salaryType: "Monthly" as const,
    intime: "2026-01-15 08:00:00",
    outtime: "2026-01-15 16:00:00",
    spentMinutes: 480,
  };

  it("pays a worked day when the holiday count swallows the month", () => {
    // 22 weekdays in January 2026; a calendar marked closed for all of them.
    const r = calculateSalaryDay({ ...monthly, holidays: 30 });
    // The month's own length is the divisor, so the day pays as a full day.
    expect(r.todaySalary).toBeCloseTo(200, 2);
  });

  it("still takes real closed days off the divisor", () => {
    const r = calculateSalaryDay({ ...monthly, holidays: 2 });
    // 4400 / 20 working days = $220 for the day.
    expect(r.todaySalary).toBeCloseTo(220, 2);
  });

  it("falls back to the default shift when a shift has no hours", () => {
    const r = calculateSalaryDay({ ...monthly, shiftHours: 0, holidays: 0 });
    expect(Number.isFinite(r.todaySalary)).toBe(true);
    // Eight hours, as a shift with nothing in it cannot say otherwise.
    expect(r.todaySalary).toBeCloseTo(200, 2);
  });

  it("pays a weekly salary when the week is all closed days", () => {
    const r = calculateSalaryDay({
      ...monthly,
      salary: 1000,
      salaryType: "Weekly",
      holidays: 7,
    });
    expect(r.todaySalary).toBeCloseTo(200, 2);
  });
});
