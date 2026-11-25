import { describe, expect, it } from "vitest";

import { ROLE } from "@/config/constants";

import { isGroupMember } from "./group-membership";

/**
 * A teacher reads the groups they are in.
 *
 * `listGroups` answers with every staff group in the school and its whole
 * membership — right for the office's own screen, and handed straight to a
 * teacher it was the staffroom's address book: who is grouped with whom, and
 * the last thing said in each thread, for groups they were never put in.
 *
 * The trap these pin is the id spaces. A role "5" member row holds a
 * `users.id`; a role "2" row holds a `teachers.id`. Those numbers overlap, so
 * matching a login id against a role-2 row makes somebody a member of
 * whichever group happens to hold a teacher carrying that number.
 */
describe("who is in a staff group", () => {
  const office = { role: ROLE.SCHOOL_ADMIN, teacherId: null };
  const teacher = { role: ROLE.TEACHER, teacherId: 7 };

  const members = [
    { staff_id: 128, role: "5" },
    { staff_id: 7, role: "2" },
  ];

  it("lets the office read a group it is not a member of", () => {
    expect(isGroupMember(office, [])).toBe(true);
  });

  it("lets a teacher read a group their staff row is in", () => {
    expect(isGroupMember(teacher, members)).toBe(true);
  });

  it("keeps a teacher out of a group they are not in", () => {
    expect(isGroupMember(teacher, [{ staff_id: 9, role: "2" }])).toBe(false);
    expect(isGroupMember(teacher, [])).toBe(false);
  });

  /* The overlap: 128 is an admin's `users.id` here, not a teacher's staff row. */
  it("does not read an admin's row as a teacher of the same number", () => {
    expect(isGroupMember({ role: ROLE.TEACHER, teacherId: 128 }, members)).toBe(
      false,
    );
  });

  it("answers no for a teacher with no staff record", () => {
    expect(
      isGroupMember({ role: ROLE.TEACHER, teacherId: null }, members),
    ).toBe(false);
  });

  it("answers no for anybody else", () => {
    expect(isGroupMember({ role: ROLE.PARENT, teacherId: null }, members)).toBe(
      false,
    );
    expect(isGroupMember({ role: null, teacherId: 7 }, members)).toBe(false);
  });
});
