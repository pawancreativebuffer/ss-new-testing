import { describe, expect, it } from "vitest";

import { likeTerm } from "./like-term";

/**
 * The bug this covers: what somebody types into a search box went straight into
 * a `LIKE` pattern, where `%` and `_` are wildcards. A single `%` matched every
 * row in the table, and a name with an underscore in it matched more than the
 * name. Nothing was ever unsafe — the value is a bound parameter — the list
 * simply did not answer the question that was asked.
 */
describe("likeTerm", () => {
  it("leaves ordinary text alone", () => {
    expect(likeTerm("Navneet")).toBe("Navneet");
    expect(likeTerm("o'brien")).toBe("o'brien");
    expect(likeTerm("")).toBe("");
  });

  it("makes a wildcard mean itself", () => {
    expect(likeTerm("%")).toBe("\\%");
    expect(likeTerm("_")).toBe("\\_");
    expect(likeTerm("50% off")).toBe("50\\% off");
    expect(likeTerm("first_name")).toBe("first\\_name");
  });

  it("escapes the escape character first", () => {
    expect(likeTerm("a\\b")).toBe("a\\\\b");
    expect(likeTerm("\\%")).toBe("\\\\\\%");
  });

  it("escapes every occurrence, not just the first", () => {
    expect(likeTerm("%%")).toBe("\\%\\%");
    expect(likeTerm("a_b_c")).toBe("a\\_b\\_c");
  });
});
