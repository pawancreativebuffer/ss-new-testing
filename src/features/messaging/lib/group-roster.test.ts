import { describe, expect, it } from "vitest";

import { currentRoster } from "./group-roster";

/**
 * Built from what the database really held: office group 23 lists three
 * teachers (567, 715, 721) beside the office, and the groups of child 164 still
 * list parent 934 after he was unlinked from that child. Every one of them was
 * being sent the text of each message in those chats, and could open them.
 */
describe("currentRoster", () => {
  const admins = [2, 323, 324, 511];

  it("leaves teachers out of an office group, whatever group_member says", () => {
    const roster = currentRoster({
      memberIds: [2, 323, 324, 511, 935, 567, 715, 721],
      adminIds: admins,
      parentIds: [935],
      teacherIds: [], // an office group has no teachers
    });
    expect(roster.all.sort()).toEqual([2, 323, 324, 511, 935].sort());
    expect(roster.staff).not.toContain(567);
    expect(roster.staff).not.toContain(715);
    expect(roster.staff).not.toContain(721);
  });

  it("keeps the room's teachers in a classroom group", () => {
    const roster = currentRoster({
      memberIds: [2, 935, 504],
      adminIds: admins,
      parentIds: [935],
      teacherIds: [504],
    });
    expect(roster.staff.sort()).toEqual([2, 504].sort());
    expect(roster.parents).toEqual([935]);
  });

  it("drops a parent who has been unlinked from the child", () => {
    const roster = currentRoster({
      memberIds: [2, 934, 935],
      adminIds: admins,
      parentIds: [935], // 934 is no longer this child's parent
      teacherIds: [],
    });
    expect(roster.all).not.toContain(934);
    expect(roster.parents).toEqual([935]);
  });

  it("never adds somebody group_member does not list", () => {
    const roster = currentRoster({
      memberIds: [2],
      adminIds: admins,
      parentIds: [935],
      teacherIds: [504],
    });
    expect(roster.all).toEqual([2]);
  });

  it("does not count a child's login or a fundraising account as family", () => {
    // Both sit in group_member with the parent role; neither is a parent.
    const roster = currentRoster({
      memberIds: [2, 935, 899, 600],
      adminIds: admins,
      parentIds: [935],
      teacherIds: [],
    });
    expect(roster.parents).toEqual([935]);
    expect(roster.all).not.toContain(899);
    expect(roster.all).not.toContain(600);
  });

  it("answers each person once, and ignores ids that are not ids", () => {
    const roster = currentRoster({
      memberIds: [2, 2, 935, 935, 0, -1, Number.NaN],
      adminIds: admins,
      parentIds: [935],
      teacherIds: [],
    });
    expect(roster.all.sort()).toEqual([2, 935].sort());
  });
});
