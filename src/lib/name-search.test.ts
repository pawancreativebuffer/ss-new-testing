import { describe, expect, it } from "vitest";

import { matchesSearch } from "./name-search";

/**
 * The bug this covers: payroll took no search, so the phone matched a typed
 * name over the rows already loaded — a member of staff further down a busy
 * month could not be found by name at all. The server matches it now, across
 * the whole range, before the list is cut into pages.
 */
describe("matchesSearch", () => {
  it("matches any part of the name, whatever the case", () => {
    expect(matchesSearch("Joanne Smith", "ann")).toBe(true);
    expect(matchesSearch("Joanne Smith", "SMITH")).toBe(true);
  });

  it("does not match a name that is not there", () => {
    expect(matchesSearch("Joanne Smith", "rob")).toBe(false);
  });

  it("matches everything when nothing is typed", () => {
    expect(matchesSearch("Joanne Smith", undefined)).toBe(true);
    expect(matchesSearch("Joanne Smith", "")).toBe(true);
    expect(matchesSearch("Joanne Smith", "   ")).toBe(true);
  });

  it("ignores spaces around what was typed", () => {
    expect(matchesSearch("Joanne Smith", "  joanne ")).toBe(true);
  });

  it("never matches a missing name against a real search", () => {
    expect(matchesSearch(null, "joanne")).toBe(false);
    expect(matchesSearch(undefined, "joanne")).toBe(false);
  });
});
