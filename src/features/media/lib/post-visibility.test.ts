import { describe, expect, it } from "vitest";

import { ROLE } from "@/config/constants";

import { mayReadPost, mayRemoveComment } from "./post-visibility";

/**
 * The bug these pin: every door onto a single post took the id on trust. A
 * parent's token asking for the post id next along read another family's
 * photograph — its caption, the child's name, and a freshly signed link to the
 * file itself — and could comment on it, like it, or delete the comments
 * underneath.
 */
describe("mayReadPost", () => {
  const approved = { kidId: 11, status: 1, uploadBy: 90 };
  const parent = { id: 7, role: ROLE.PARENT, scope: [11, 22] };

  it("gives a parent their own child's published post", () => {
    expect(mayReadPost(parent, approved)).toBe(true);
  });

  it("refuses another family's child", () => {
    expect(mayReadPost(parent, { ...approved, kidId: 99 })).toBe(false);
  });

  it("keeps a post the office has not published away from the family", () => {
    expect(mayReadPost(parent, { ...approved, status: null })).toBe(false);
    expect(mayReadPost(parent, { ...approved, status: 0 })).toBe(false);
  });

  it("lets every family read the school's own post", () => {
    expect(mayReadPost(parent, { kidId: null, status: 1, uploadBy: 90 })).toBe(
      true,
    );
  });

  it("does not let the school's unpublished post out early", () => {
    expect(
      mayReadPost(parent, { kidId: null, status: null, uploadBy: 90 }),
    ).toBe(false);
  });

  it("gives a teacher the children of their rooms", () => {
    const teacher = { id: 90, role: ROLE.TEACHER, scope: [11] };
    expect(mayReadPost(teacher, approved)).toBe(true);
    expect(mayReadPost(teacher, { ...approved, kidId: 99, uploadBy: 1 })).toBe(
      false,
    );
  });

  it("keeps the uploader's own post theirs while it waits", () => {
    const teacher = { id: 90, role: ROLE.TEACHER, scope: [11] };
    expect(mayReadPost(teacher, { ...approved, status: null })).toBe(true);
  });

  it("takes a child's photographs from a teacher once the child leaves their rooms", () => {
    // They posted it, but the child is in another room now.
    const teacher = { id: 90, role: ROLE.TEACHER, scope: [11] };
    expect(mayReadPost(teacher, { ...approved, kidId: 99 })).toBe(false);
    expect(mayReadPost(teacher, { ...approved, kidId: 99, status: null })).toBe(
      false,
    );
    // A school-wide post they made is still theirs.
    expect(
      mayReadPost(teacher, { kidId: null, status: null, uploadBy: 90 }),
    ).toBe(true);
  });

  it("gives the office everything, published or not", () => {
    const office = { id: 1, role: ROLE.SCHOOL_ADMIN, scope: undefined };
    expect(mayReadPost(office, { ...approved, status: null, kidId: 99 })).toBe(
      true,
    );
  });

  /*
   * A Kid login once read all 47 students' chats because the default was "no
   * restriction". An account whose role means nothing here gets the school's
   * published notices and no child's photographs.
   */
  it("fails closed for a role nobody recognises", () => {
    const stranger = { id: 500, role: 99, scope: [-1] };
    expect(mayReadPost(stranger, approved)).toBe(false);
    expect(
      mayReadPost(stranger, { kidId: null, status: 1, uploadBy: 90 }),
    ).toBe(true);
  });
});

describe("mayRemoveComment", () => {
  it("lets the writer take their own comment down", () => {
    expect(
      mayRemoveComment({ id: 7, role: ROLE.PARENT }, { authorId: 7 }),
    ).toBe(true);
  });

  it("refuses somebody else's comment", () => {
    expect(
      mayRemoveComment({ id: 7, role: ROLE.PARENT }, { authorId: 8 }),
    ).toBe(false);
    expect(
      mayRemoveComment({ id: 7, role: ROLE.TEACHER }, { authorId: 8 }),
    ).toBe(false);
  });

  it("lets the office clear anything", () => {
    expect(
      mayRemoveComment({ id: 1, role: ROLE.SCHOOL_ADMIN }, { authorId: 8 }),
    ).toBe(true);
  });

  it("refuses a comment with no author on it", () => {
    expect(
      mayRemoveComment({ id: 7, role: ROLE.TEACHER }, { authorId: null }),
    ).toBe(false);
  });
});
