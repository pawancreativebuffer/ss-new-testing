import { describe, expect, it } from "vitest";

import { childScope } from "./child-scope";

/**
 * A family with two children reads one wall at a time.
 *
 * The bug these cover: a parent switched to one child and found the other
 * child's private photographs on the "all" tab, because "all" asked for every
 * child they have. A private post is about one child and is for that child's
 * family; a sibling's wall is not where it belongs.
 */
describe("childScope", () => {
  const parent = { tab: "all", isOffice: false, scope: [11, 22] };

  it("gives a parent the chosen child and the school, not the sibling", () => {
    expect(childScope({ ...parent, kidId: 11 })).toEqual({
      kind: "withSchool",
      kidIds: [11],
    });
  });

  it("answers with nothing for a child the reader may not see", () => {
    expect(childScope({ ...parent, kidId: 99 })).toEqual({ kind: "none" });
  });

  it("keeps the school's posts out of the children's own tab", () => {
    expect(childScope({ ...parent, tab: "private", kidId: 22 })).toEqual({
      kind: "exact",
      kidId: 22,
    });
  });

  it("leaves the office's filter exact", () => {
    expect(
      childScope({ tab: "all", isOffice: true, kidId: 11, scope: undefined }),
    ).toEqual({ kind: "exact", kidId: 11 });
  });

  it("lets a teacher narrow to one child of their rooms", () => {
    expect(
      childScope({ tab: "all", isOffice: false, kidId: 7, scope: [7, 8, 9] }),
    ).toEqual({ kind: "withSchool", kidIds: [7] });
  });
});
