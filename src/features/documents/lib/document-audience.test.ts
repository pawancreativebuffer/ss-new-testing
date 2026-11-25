import { describe, expect, it } from "vitest";

import { ROLE } from "@/config/constants";

import { documentAudience, needsOwnKidIds } from "./document-audience";

/**
 * Who an empty picker sends to, role by role.
 *
 * The bug these cover: the screen said "leave empty to send it to every
 * student" and a teacher who did exactly that was refused with "Choose at least
 * one student." Their picker only ever holds the children of their own rooms,
 * so an empty one can only mean those children — and naming them is also what
 * notifies the families. For the office an empty picker still means the school
 * itself, which the document says by carrying an audience and no child at all.
 */
describe("documentAudience", () => {
  const form = { audience: ROLE.KID, kidIds: [] };

  it("leaves the office's empty picker empty — the school, not a list", () => {
    expect(documentAudience({ ...form, role: ROLE.SCHOOL_ADMIN })).toEqual({
      kind: "send",
      kidIds: [],
    });
  });

  it("keeps the children the office named", () => {
    expect(
      documentAudience({
        role: ROLE.SCHOOL_ADMIN,
        audience: ROLE.KID,
        kidIds: [11, 22],
      }),
    ).toEqual({ kind: "send", kidIds: [11, 22] });
  });

  it("sends a teacher's empty picker to the children of their rooms", () => {
    expect(
      documentAudience({ ...form, role: ROLE.TEACHER, ownKidIds: [11, 22] }),
    ).toEqual({ kind: "send", kidIds: [11, 22] });
  });

  it("refuses a teacher with no students rather than writing it for nobody", () => {
    expect(
      documentAudience({ ...form, role: ROLE.TEACHER, ownKidIds: [] }),
    ).toEqual({
      kind: "refuse",
      message: "There are no students in your rooms to send this to.",
    });
  });

  it("refuses a teacher whose rooms were never read", () => {
    expect(documentAudience({ ...form, role: ROLE.TEACHER })).toEqual({
      kind: "refuse",
      message: "There are no students in your rooms to send this to.",
    });
  });

  it("lets a teacher name their own students", () => {
    expect(
      documentAudience({
        role: ROLE.TEACHER,
        audience: ROLE.KID,
        kidIds: [22],
        ownKidIds: [11, 22],
      }),
    ).toEqual({ kind: "send", kidIds: [22] });
  });

  it("refuses a teacher a child of another room", () => {
    expect(
      documentAudience({
        role: ROLE.TEACHER,
        audience: ROLE.KID,
        kidIds: [22, 99],
        ownKidIds: [11, 22],
      }),
    ).toEqual({
      kind: "refuse",
      message: "This can only be sent to your own students.",
    });
  });

  it("refuses a teacher the staff audience, empty picker or not", () => {
    for (const kidIds of [[], [11]]) {
      expect(
        documentAudience({
          role: ROLE.TEACHER,
          audience: ROLE.TEACHER,
          kidIds,
          ownKidIds: [11, 22],
        }),
      ).toEqual({
        kind: "refuse",
        message: "This can only be sent to your own students.",
      });
    }
  });

  it("refuses anybody who is neither the office nor a teacher", () => {
    expect(documentAudience({ ...form, role: ROLE.PARENT })).toEqual({
      kind: "refuse",
      message: "Documents can be sent by teachers and by the office.",
    });
  });

  it("refuses a document addressed to nothing at all", () => {
    for (const audience of [null, undefined, ROLE.PARENT, ROLE.FUNDRAISING]) {
      expect(
        documentAudience({ role: ROLE.SCHOOL_ADMIN, audience, kidIds: [] }),
      ).toEqual({
        kind: "refuse",
        message: "Choose whether this is for staff or for students.",
      });
    }
  });

  it("reads a teacher's roster and nobody else's", () => {
    expect(needsOwnKidIds(ROLE.TEACHER)).toBe(true);
    for (const role of [ROLE.SCHOOL_ADMIN, ROLE.PARENT]) {
      expect(needsOwnKidIds(role)).toBe(false);
    }
  });
});
