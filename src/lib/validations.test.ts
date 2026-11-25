import { describe, expect, it } from "vitest";

import { flagSchema } from "@/lib/validations";

describe("flagSchema", () => {
  it("reads what a form actually sends", () => {
    for (const off of ["0", "false", "", "no", "off"]) {
      expect(flagSchema.parse(off), off).toBe(false);
    }
    for (const on of ["1", "true", "yes", "on"]) {
      expect(flagSchema.parse(on), on).toBe(true);
    }
    expect(flagSchema.parse(true)).toBe(true);
    expect(flagSchema.parse(false)).toBe(false);
    expect(flagSchema.parse(0)).toBe(false);
    expect(flagSchema.parse(1)).toBe(true);
  });
});
