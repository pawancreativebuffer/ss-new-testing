import { describe, expect, it } from "vitest";

import { decodeCursor, encodeCursor } from "./list-cursor";

/**
 * The bug this covers: the roster was paged by offset, so a student added or
 * removed while somebody scrolled shifted every row — one child came up twice,
 * or one was skipped and never shown. A page now starts after the last row of
 * the one before, and this is that row, carried as an opaque string.
 */
describe("list cursor", () => {
  it("comes back as it went out", () => {
    const cursor = { name: "Aditi", id: 164 };
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
  });

  it("survives names that are not plain ASCII", () => {
    const cursor = { name: "Zoë O'Brien-Núñez 👋", id: 7 };
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
  });

  it("keeps an empty name, which is how a child with no name sorts", () => {
    expect(decodeCursor(encodeCursor({ name: "", id: 3 }))).toEqual({
      name: "",
      id: 3,
    });
  });

  it("starts from the top when there is no cursor", () => {
    expect(decodeCursor(undefined)).toBeNull();
    expect(decodeCursor(null)).toBeNull();
    expect(decodeCursor("")).toBeNull();
  });

  it("starts from the top rather than failing on a cursor it did not make", () => {
    for (const raw of [
      "not-a-cursor",
      Buffer.from("{}").toString("base64url"),
      Buffer.from('["Aditi"]').toString("base64url"),
      Buffer.from('["Aditi", "164"]').toString("base64url"),
      Buffer.from('["Aditi", -1]').toString("base64url"),
      Buffer.from('["Aditi", 1.5]').toString("base64url"),
      Buffer.from("[42, 164]").toString("base64url"),
    ]) {
      expect(decodeCursor(raw)).toBeNull();
    }
  });
});
