import { describe, expect, it } from "vitest";

/**
 * A part-time room is joined from somewhere, so there has to be a somewhere.
 *
 * A child in an after-school group and no room of their own belongs to no
 * teacher: their attendance has nowhere to be taken, the room's staff never see
 * them, and anything addressed to "the child's room" reaches nobody. The rule
 * is checked against what a save *leaves behind*, not only what it carries,
 * which is the part worth pinning down here.
 */
function allowed(after: { full: number | null; part: number | null }): boolean {
  return !(after.part && !after.full);
}

const after = (
  now: { full: number | null; part: number | null },
  save: { full?: number | null; part?: number | null },
) => ({
  full: save.full !== undefined ? save.full : now.full,
  part: save.part !== undefined ? save.part : now.part,
});

describe("a student's rooms after a save", () => {
  const none = { full: null, part: null };

  it("refuses a part-time room on its own", () => {
    expect(allowed(after(none, { part: 38 }))).toBe(false);
  });

  it("allows a part-time room alongside a full-time one", () => {
    expect(allowed(after(none, { full: 15, part: 38 }))).toBe(true);
    expect(allowed(after({ full: 15, part: null }, { part: 38 }))).toBe(true);
  });

  it("refuses taking the full-time room away under a part-time one", () => {
    expect(allowed(after({ full: 15, part: 38 }, { full: null }))).toBe(false);
  });

  it("leaves a child with neither room alone", () => {
    expect(allowed(after(none, {}))).toBe(true);
    expect(allowed(after({ full: 15, part: 38 }, { part: null }))).toBe(true);
  });
});
