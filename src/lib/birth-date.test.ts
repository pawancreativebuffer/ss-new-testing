import { describe, expect, it } from "vitest";

import { birthDateSchema, todayISO } from "@/lib/validations";
import { campRegistrationSchema } from "@/features/camp/schemas";
import { profileFormSchema } from "@/features/settings/schemas";
import { studentFormSchema } from "@/features/students/schemas";
import { teacherFormSchema } from "@/features/teachers/schemas";

/** A year from now, as `YYYY-MM-DD`. */
function nextYear(): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

describe("birthDateSchema", () => {
  it("takes a past date, today, and blank", () => {
    for (const value of ["2019-04-11", todayISO(), "", null, undefined]) {
      expect(birthDateSchema.safeParse(value).success).toBe(true);
    }
  });

  it("refuses the future and anything unreadable", () => {
    for (const value of [nextYear(), "1899-01-01", "not-a-date"]) {
      expect(birthDateSchema.safeParse(value).success).toBe(false);
    }
  });
});

describe("every form that asks for a date of birth", () => {
  it("refuses one in the future", () => {
    const dob = nextYear();
    expect(studentFormSchema.safeParse({ name: "Student", dob }).success).toBe(
      false,
    );
    expect(
      teacherFormSchema.safeParse({
        name: "Teacher",
        email: "teacher@example.com",
        phone: "2025550143",
        dob,
      }).success,
    ).toBe(false);
    expect(
      profileFormSchema.safeParse({
        name: "Teacher",
        email: "teacher@example.com",
        dob,
      }).success,
    ).toBe(false);
    expect(
      campRegistrationSchema.safeParse({
        student_name: "Student",
        student_dob: dob,
        tshirt: 1,
        parent_name: "Parent",
      }).success,
    ).toBe(false);
  });
});
