import { describe, expect, it } from "vitest";

import { discountedPrice, money, taxPrice } from "./pricing";

/** Faithful ports of the legacy `helpers.php` cart math (CLAUDE.md §8). */
describe("pricing", () => {
  it("discountedPrice applies the percentage then multiplies by quantity", () => {
    // $2 at 10% off = $1.80 each.
    expect(discountedPrice(2, 10, 1)).toBeCloseTo(1.8, 10);
    expect(discountedPrice(2, 10, 3)).toBeCloseTo(5.4, 10);
  });

  it("discountedPrice with no discount is price × quantity", () => {
    expect(discountedPrice(50, 0, 2)).toBe(100);
  });

  it("taxPrice adds a flat 10%", () => {
    expect(taxPrice(2)).toBeCloseTo(2.2, 10);
    expect(taxPrice(100)).toBeCloseTo(110, 10);
    expect(taxPrice(0)).toBe(0);
  });

  it("money rounds to two decimals", () => {
    expect(money(2.199999)).toBe(2.2);
    expect(money(1.239)).toBe(1.24);
    expect(money(99.999)).toBe(100);
    expect(money(5.4)).toBe(5.4);
  });
});
