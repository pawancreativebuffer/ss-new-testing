/**
 * Commerce pricing helpers — faithful ports of the legacy `app/helpers.php`
 * (`discountedPrice`, `taxPrice`). Pure functions reused by the cart, checkout, and pledge
 * flows (CLAUDE.md §8). Tax is a flat 10% on the unit price (legacy hardcoded).
 */

/** `(price - price*discount%) * qty` — legacy `Helper::discountedPrice`. */
export function discountedPrice(
  price: number,
  discountPct: number | null | undefined,
  quantity = 1,
): number {
  const dis = discountPct ?? 0;
  const discount = price * (dis / 100);
  return (price - discount) * quantity;
}

/** `price + price*10%` — legacy `Helper::taxPrice` (flat 10% tax on the unit price). */
export function taxPrice(price: number): number {
  return price + (price * 10) / 100;
}

/** Round a money value to 2 dp. */
export function money(value: number): number {
  return Math.round(value * 100) / 100;
}
