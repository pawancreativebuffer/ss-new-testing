import { describe, expect, it } from "vitest";

import { isZip } from "@/lib/validations";
import { profileFormSchema } from "@/features/settings/schemas";
import { studentFormSchema } from "@/features/students/schemas";
import { teacherFormSchema } from "@/features/teachers/schemas";

describe("a zip code", () => {
  it("takes five to nine digits, written either way", () => {
    for (const value of [
      "33301",
      "333011234",
      "33301-1234",
      "",
      null,
      undefined,
    ]) {
      expect(isZip(value), String(value)).toBe(true);
    }
  });

  it("refuses anything shorter, longer, or not a number", () => {
    for (const value of ["3330", "1234567890", "ABCDE", "3330A", "33 301"]) {
      expect(isZip(value), value).toBe(false);
    }
  });
});

describe("every form that asks for one", () => {
  const tooShort = "3330";

  it("refuses a short zip", () => {
    expect(
      studentFormSchema.safeParse({ name: "Student", postcode: tooShort })
        .success,
    ).toBe(false);
    expect(
      teacherFormSchema.safeParse({
        name: "Teacher",
        email: "teacher@example.com",
        phone: "2025550143",
        zipcode: tooShort,
      }).success,
    ).toBe(false);
    expect(
      profileFormSchema.safeParse({
        name: "Teacher",
        email: "teacher@example.com",
        zipcode: tooShort,
      }).success,
    ).toBe(false);
  });

  it("takes a real one", () => {
    expect(
      studentFormSchema.safeParse({ name: "Student", postcode: "33301-1234" })
        .success,
    ).toBe(true);
  });
});
