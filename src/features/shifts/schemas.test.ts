import { describe, expect, it } from "vitest";

import { shiftFormSchema } from "./schemas";

/**
 * A shift that runs for two and a half hours can be saved.
 *
 * The hours box is filled from the times and is read-only, and it holds a
 * whole number — so the check is "the nearest hour". It was written `>= 0.5`,
 * which for an exact half-hour span rejected both neighbouring hours: 2 was
 * half an hour out, 3 was half an hour out, and there was no third answer.
 * Every such shift failed to save with a complaint about a field the person
 * cannot type in, from the portal and from the phone alike.
 */
describe("the shift form", () => {
  const base = { name: "After school", start_time: "15:30", end_time: "18:00" };

  it("accepts an exact half-hour span rounded down", () => {
    const result = shiftFormSchema.safeParse({ ...base, shift_hours: 2 });
    expect(
      result.success
        ? []
        : result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    ).toEqual([]);
  });

  it("accepts the same span rounded up", () => {
    expect(shiftFormSchema.safeParse({ ...base, shift_hours: 3 }).success).toBe(
      true,
    );
  });

  it("still refuses hours that are nowhere near the times", () => {
    const result = shiftFormSchema.safeParse({ ...base, shift_hours: 8 });
    expect(result.success).toBe(false);
    expect(
      !result.success &&
        result.error.issues.some((i) => i.path[0] === "shift_hours"),
    ).toBe(true);
  });

  /* `durationMinutes` wraps past midnight, so an end before the start is a
     night shift and is measured as one — 18:00 to 15:30 is 21½ hours, not a
     mistake. What is refused is calling it three. */
  it("reads an end before the start as an overnight shift", () => {
    const night = { name: "Night", start_time: "18:00", end_time: "15:30" };
    expect(
      shiftFormSchema.safeParse({ ...night, shift_hours: 21 }).success,
    ).toBe(true);
    expect(
      shiftFormSchema.safeParse({ ...night, shift_hours: 3 }).success,
    ).toBe(false);
  });

  it("keeps a whole-hour shift matching its own length", () => {
    const result = shiftFormSchema.safeParse({
      name: "Morning",
      start_time: "09:00",
      end_time: "17:00",
      shift_hours: 8,
    });
    expect(result.success).toBe(true);
  });
});
