import { describe, expect, it } from "vitest";

import { ROLE } from "@/config/constants";

import { mayEditNote, mayFileNote, mayReadNote } from "./note-audience";

/**
 * The bugs these pin: `GET /api/note/show/{id}` asked only for a token, so
 * walking the ids read every note in the school — including the ones still
 * waiting for the office, which the list hides from families on purpose. And
 * `POST /api/note/update` checked only that the note existed, so a parent could
 * take a teacher's note, point it at their own child and leave it approved.
 */
describe("mayReadNote", () => {
  const approved = { attendeeUserId: 500, status: 1, createdByUserId: 90 };
  const family = { id: 7, attendeeUserIds: [500, 501], approvedOnly: true };

  it("gives a family their own child's approved note", () => {
    expect(mayReadNote(family, approved)).toBe(true);
  });

  it("refuses another family's child", () => {
    expect(mayReadNote(family, { ...approved, attendeeUserId: 999 })).toBe(
      false,
    );
  });

  it("keeps a note the office has not read yet from the family", () => {
    expect(mayReadNote(family, { ...approved, status: null })).toBe(false);
    expect(mayReadNote(family, { ...approved, status: 2 })).toBe(false);
  });

  it("gives a teacher a waiting note about a child of their rooms", () => {
    const teacher = { id: 90, attendeeUserIds: [500], approvedOnly: false };
    expect(mayReadNote(teacher, { ...approved, status: null })).toBe(true);
  });

  it("lets the writer read their own note back, rejection and all", () => {
    const teacher = { id: 90, attendeeUserIds: [], approvedOnly: false };
    expect(mayReadNote(teacher, { ...approved, status: 2 })).toBe(true);
  });

  it("gives the office everything", () => {
    const office = { id: 1, attendeeUserIds: undefined, approvedOnly: false };
    expect(
      mayReadNote(office, {
        attendeeUserId: 999,
        status: null,
        createdByUserId: 90,
      }),
    ).toBe(true);
  });

  it("fails closed when the scope is empty", () => {
    const nobody = { id: 42, attendeeUserIds: [], approvedOnly: true };
    expect(mayReadNote(nobody, approved)).toBe(false);
  });

  it("refuses a note about nobody to anyone but the office", () => {
    const teacher = { id: 90, attendeeUserIds: [500], approvedOnly: false };
    expect(
      mayReadNote(teacher, {
        attendeeUserId: null,
        status: 1,
        createdByUserId: 3,
      }),
    ).toBe(false);
  });
});

describe("mayFileNote", () => {
  it("is the school's act", () => {
    expect(mayFileNote(ROLE.SCHOOL_ADMIN)).toBe(true);
    expect(mayFileNote(ROLE.TEACHER)).toBe(true);
  });

  it("is not a family's", () => {
    expect(mayFileNote(ROLE.PARENT)).toBe(false);
    expect(mayFileNote(ROLE.KID)).toBe(false);
    expect(mayFileNote(null)).toBe(false);
    expect(mayFileNote(99)).toBe(false);
  });
});

describe("mayEditNote", () => {
  it("lets the writer edit their own", () => {
    expect(
      mayEditNote({ id: 90, role: ROLE.TEACHER }, { createdByUserId: 90 }),
    ).toBe(true);
  });

  it("refuses somebody else's note", () => {
    expect(
      mayEditNote({ id: 91, role: ROLE.TEACHER }, { createdByUserId: 90 }),
    ).toBe(false);
    expect(
      mayEditNote({ id: 7, role: ROLE.PARENT }, { createdByUserId: 90 }),
    ).toBe(false);
  });

  it("lets the office edit anything", () => {
    expect(
      mayEditNote({ id: 1, role: ROLE.SCHOOL_ADMIN }, { createdByUserId: 90 }),
    ).toBe(true);
  });
});
