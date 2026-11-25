import { describe, expect, it } from "vitest";

import { toCsv } from "./export";

/**
 * A spreadsheet runs what looks like a formula.
 *
 * Names and free-text remarks go into these files exactly as they were typed,
 * so a cell that opens with `=`, `+`, `-`, `@` or a tab used to be live code by
 * the time the office opened the roster.
 */
describe("toCsv", () => {
  it("keeps a cell that looks like a formula as text", () => {
    const csv = toCsv(["Name"], [["=1+1"], ["+1234567890"], ["@room"]]);
    expect(csv.split("\r\n").slice(1)).toEqual([
      "'=1+1",
      "'+1234567890",
      "'@room",
    ]);
  });

  it("keeps a name that starts with a minus sign as text", () => {
    expect(toCsv(["Name"], [["-Ann"]]).split("\r\n")[1]).toBe("'-Ann");
  });

  it("leaves figures alone, negative ones included", () => {
    expect(
      toCsv(["Pay"], [[-12.5], ["-12.5"], [0]])
        .split("\r\n")
        .slice(1),
    ).toEqual(["-12.5", "-12.5", "0"]);
  });

  it("quotes a cell carrying a comma, a quote, a newline or a tab", () => {
    const csv = toCsv(
      ["Remark"],
      [['Said "no", twice'], ["two\nlines"], ["a\tb"]],
    );
    expect(csv.split("\r\n").slice(1).join("|")).toBe(
      '"Said ""no"", twice"|"two\nlines"|"a\tb"',
    );
  });

  it("writes the header row first", () => {
    expect(toCsv(["A", "B"], [[1, 2]])).toBe("A,B\r\n1,2");
  });
});
