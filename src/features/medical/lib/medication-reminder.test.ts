import { describe, expect, it } from "vitest";

import { isMedicationReminderDue } from "./medication-reminder";

/**
 * The bug this covers: the reminder fired only on the exact minute five before
 * the dose, so a scheduler run that was late or skipped meant no reminder.
 */
describe("isMedicationReminderDue", () => {
  const dose = 9 * 60; // 09:00

  it("is due five minutes ahead, and in every minute up to the dose", () => {
    expect(isMedicationReminderDue(dose, dose - 5)).toBe(true);
    expect(isMedicationReminderDue(dose, dose - 2)).toBe(true);
    expect(isMedicationReminderDue(dose, dose)).toBe(true);
  });

  it("is not due earlier, or once the dose time has passed", () => {
    expect(isMedicationReminderDue(dose, dose - 6)).toBe(false);
    expect(isMedicationReminderDue(dose, dose + 1)).toBe(false);
  });

  it("wraps around midnight", () => {
    expect(isMedicationReminderDue(3, 1438)).toBe(true); // 00:03 at 23:58
  });
});
