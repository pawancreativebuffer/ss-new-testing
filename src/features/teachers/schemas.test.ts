import { describe, expect, it } from "vitest";

import { teacherFormSchema } from "./schemas";

/**
 * Pay is a figure, inside the bounds a figure can have.
 *
 * `salary` was an unbounded `z.coerce.number()`, so `-5000` saved and payroll
 * then reported a day's work as `-$227.27`, and `1e9` saved just as happily.
 * `name` had no ceiling against a VarChar(255) column, so a longer one was
 * accepted here and refused by the database as an unexplained save failure.
 */
describe("the staff form", () => {
  const base = {
    name: "Alex Moreno",
    email: "alex@example.com",
    phone: "9545551234",
  };

  it("keeps an ordinary salary", () => {
    const result = teacherFormSchema.safeParse({
      ...base,
      salary: "4200",
      salary_type: "Monthly",
    });
    expect(result.success && result.data.salary).toBe(4200);
  });

  it("still treats an empty salary box as unset", () => {
    const result = teacherFormSchema.safeParse({ ...base, salary: "" });
    expect(result.success).toBe(true);
    expect(result.success && result.data.salary).toBeUndefined();
  });

  it("refuses a negative salary", () => {
    const result = teacherFormSchema.safeParse({ ...base, salary: "-5000" });
    expect(result.success).toBe(false);
    expect(
      !result.success &&
        result.error.issues.some((i) => i.path[0] === "salary"),
    ).toBe(true);
  });

  it("refuses a salary that is not a real figure", () => {
    expect(teacherFormSchema.safeParse({ ...base, salary: 1e9 }).success).toBe(
      false,
    );
  });

  it("refuses a name longer than the column", () => {
    const result = teacherFormSchema.safeParse({
      ...base,
      name: "a".repeat(256),
    });
    expect(result.success).toBe(false);
  });

  it("keeps a name that fits", () => {
    expect(
      teacherFormSchema.safeParse({ ...base, name: "a".repeat(255) }).success,
    ).toBe(true);
  });
});
