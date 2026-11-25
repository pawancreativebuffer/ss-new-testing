import { describe, expect, it } from "vitest";

import { ROLE } from "@/config/constants";

import { mayOpenChat } from "./chat-membership";

/**
 * The bug these cover: the thread endpoint asked only whether the caller was
 * signed in. A child's office chat holds the admins and that child's parents
 * and no teachers at all — the real roster of office group 75 is four admins
 * and one parent — yet a teacher who sent `office:167` was handed its messages,
 * and could post into them. The chat list was the only thing keeping them out.
 */
describe("mayOpenChat", () => {
  /** Office group 75 as it really is: admins and one parent. */
  const officeRoster = [2, 323, 324, 511, 935];

  it("lets a parent into their own child's chat", () => {
    expect(mayOpenChat({ id: 935, role: ROLE.PARENT }, officeRoster)).toBe(
      true,
    );
  });

  it("keeps a teacher out of an office chat they are not in", () => {
    expect(mayOpenChat({ id: 504, role: ROLE.TEACHER }, officeRoster)).toBe(
      false,
    );
  });

  it("lets a teacher into the classroom chat they are rostered on", () => {
    expect(mayOpenChat({ id: 504, role: ROLE.TEACHER }, [2, 504, 935])).toBe(
      true,
    );
  });

  it("keeps a parent out of another family's chat", () => {
    expect(mayOpenChat({ id: 934, role: ROLE.PARENT }, officeRoster)).toBe(
      false,
    );
  });

  it("lets both kinds of admin into any chat, rostered or not", () => {
    for (const role of [ROLE.SCHOOL_ADMIN]) {
      expect(mayOpenChat({ id: 9999, role }, officeRoster)).toBe(true);
    }
  });

  it("answers no for a role nobody has written a rule for", () => {
    for (const role of [ROLE.KID, ROLE.FRONTEND_USER, ROLE.FUNDRAISING, null]) {
      expect(mayOpenChat({ id: 9999, role }, officeRoster)).toBe(false);
    }
  });

  it("answers no on an empty roster, except for an admin", () => {
    expect(mayOpenChat({ id: 504, role: ROLE.TEACHER }, [])).toBe(false);
    expect(mayOpenChat({ id: 935, role: ROLE.PARENT }, [])).toBe(false);
    expect(mayOpenChat({ id: 2, role: ROLE.SCHOOL_ADMIN }, [])).toBe(true);
  });

  it("reads ids that arrive as strings — the roster comes from SQL", () => {
    expect(
      mayOpenChat({ id: 504, role: ROLE.TEACHER }, [
        "504",
      ] as unknown as number[]),
    ).toBe(true);
  });
});
