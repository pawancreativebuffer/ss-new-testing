import { describe, expect, it } from "vitest";

import { ROLE } from "@/config/constants";

import {
  mayListResponders,
  mayReadResponses,
  mayWriteResponses,
} from "./response-access";

/**
 * The bug these pin: the drop-off health screening answered to any token. A
 * bare user id in the path returned that family's answers, and the account to
 * write *for* came out of the request body — so one call could wipe another
 * family's answers and replace them.
 */
describe("mayReadResponses", () => {
  const parent = { id: 7, role: ROLE.PARENT };

  it("gives a family their own answers", () => {
    expect(mayReadResponses(parent, 7)).toBe(true);
  });

  it("refuses another family's", () => {
    expect(mayReadResponses(parent, 8)).toBe(false);
  });

  it("lets the office read anybody's", () => {
    expect(mayReadResponses({ id: 2, role: ROLE.SCHOOL_ADMIN }, 7)).toBe(true);
  });

  it("does not hand a teacher a family's screening", () => {
    expect(mayReadResponses({ id: 90, role: ROLE.TEACHER }, 7)).toBe(false);
  });

  it("fails closed for a role nobody recognises", () => {
    expect(mayReadResponses({ id: 500, role: 99 }, 7)).toBe(false);
    expect(mayReadResponses({ id: 500, role: null }, 7)).toBe(false);
  });
});

describe("mayWriteResponses", () => {
  it("lets a family correct their own and nobody else's", () => {
    expect(mayWriteResponses({ id: 7, role: ROLE.PARENT }, 7)).toBe(true);
    expect(mayWriteResponses({ id: 7, role: ROLE.PARENT }, 8)).toBe(false);
  });

  it("lets the office correct a family's", () => {
    expect(mayWriteResponses({ id: 1, role: ROLE.SCHOOL_ADMIN }, 7)).toBe(true);
  });
});

describe("mayListResponders", () => {
  it("is the office's sheet", () => {
    expect(mayListResponders(ROLE.SCHOOL_ADMIN)).toBe(true);
    expect(mayListResponders(ROLE.TEACHER)).toBe(false);
    expect(mayListResponders(ROLE.PARENT)).toBe(false);
    expect(mayListResponders(undefined)).toBe(false);
  });
});
