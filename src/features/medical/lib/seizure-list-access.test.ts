import { describe, expect, it } from "vitest";

import { ROLE } from "@/config/constants";

import {
  needsOwnKidIds,
  SEIZURE_PAGE_LIMIT,
  seizureListScope,
  seizurePageSize,
} from "./seizure-list-access";

describe("seizurePageSize", () => {
  it("keeps the asked page when it is within the ceiling", () => {
    expect(seizurePageSize(undefined, 20)).toBe(20);
    expect(seizurePageSize(50, 20)).toBe(20);
  });

  /* The bug: `limit=0` set the page to 100000, so one request took the whole
     table in a single answer — past the 500 every other list is clamped to. */
  it("answers a legacy limit=0 with the ceiling, not the table", () => {
    expect(seizurePageSize(0, 20)).toBe(SEIZURE_PAGE_LIMIT);
    expect(SEIZURE_PAGE_LIMIT).toBe(500);
  });

  it("clamps a page asked for beyond the ceiling", () => {
    expect(seizurePageSize(undefined, 100000)).toBe(SEIZURE_PAGE_LIMIT);
  });
});

describe("seizureListScope", () => {
  it("gives the office every child", () => {
    expect(seizureListScope(ROLE.SCHOOL_ADMIN, [])).toBeUndefined();
  });

  it("gives a teacher the children of their own rooms", () => {
    expect(seizureListScope(ROLE.TEACHER, [11, 22])).toEqual([11, 22]);
  });

  it("gives a teacher with no room nobody", () => {
    expect(seizureListScope(ROLE.TEACHER, [])).toEqual([]);
  });

  it("fails closed for everybody else", () => {
    expect(seizureListScope(ROLE.PARENT, [11])).toEqual([]);
    expect(seizureListScope(ROLE.KID, [11])).toEqual([]);
    expect(seizureListScope(null, [11])).toEqual([]);
    expect(seizureListScope(99, [11])).toEqual([]);
  });
});

describe("needsOwnKidIds", () => {
  it("is asked of a teacher and nobody else", () => {
    expect(needsOwnKidIds(ROLE.TEACHER)).toBe(true);
    expect(needsOwnKidIds(ROLE.SCHOOL_ADMIN)).toBe(false);
    expect(needsOwnKidIds(ROLE.PARENT)).toBe(false);
  });
});
