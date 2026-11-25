import { describe, expect, it } from "vitest";

import { fromAllowlist } from "./allowlist";

/**
 * The bug this covers: a list's sortable columns were read as `map[sortBy]`,
 * and an object literal answers for every key it inherits. `?sortBy=__proto__`
 * came back with an object where a builder was expected and calling it threw;
 * `valueOf` and `hasOwnProperty` went to Prisma as if they were columns. Both
 * ended as a 500 from roughly thirty list endpoints — for a word anybody can
 * type into a URL.
 */
describe("fromAllowlist", () => {
  const map: Record<string, string> = { name: "by name", guardian: "by phone" };

  it("gives back what the list allows", () => {
    expect(fromAllowlist(map, "name")).toBe("by name");
    expect(fromAllowlist(map, "guardian")).toBe("by phone");
  });

  it("answers nothing when nothing was asked for", () => {
    expect(fromAllowlist(map, undefined)).toBeUndefined();
    expect(fromAllowlist(map, null)).toBeUndefined();
    expect(fromAllowlist(map, "")).toBeUndefined();
  });

  it("answers nothing for a column nobody allowed", () => {
    expect(fromAllowlist(map, "salary")).toBeUndefined();
  });

  it("answers nothing for a key the object merely inherits", () => {
    for (const key of [
      "__proto__",
      "valueOf",
      "toString",
      "hasOwnProperty",
      "constructor",
      "isPrototypeOf",
    ]) {
      expect(fromAllowlist(map, key)).toBeUndefined();
    }
  });

  it("still answers for a key that happens to share a built-in's name", () => {
    expect(fromAllowlist({ toString: "a real column" }, "toString")).toBe(
      "a real column",
    );
  });
});
