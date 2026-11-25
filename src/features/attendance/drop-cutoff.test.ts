import { describe, expect, it } from "vitest";

import { deriveDropOpen } from "./drop-cutoff";

/** Ten in the morning, the hour the school shuts its gate. */
const CUTOFF = 10;

describe("deriveDropOpen", () => {
  it("is open through the morning", () => {
    expect(deriveDropOpen(6, 0, CUTOFF)).toBe(true);
    expect(deriveDropOpen(9, 59, CUTOFF)).toBe(true);
  });

  it("is open at ten exactly — the hour itself counts", () => {
    expect(deriveDropOpen(10, 0, CUTOFF)).toBe(true);
  });

  it("shuts from one minute past", () => {
    expect(deriveDropOpen(10, 1, CUTOFF)).toBe(false);
    expect(deriveDropOpen(10, 59, CUTOFF)).toBe(false);
  });

  it("stays shut for the rest of the day", () => {
    expect(deriveDropOpen(11, 0, CUTOFF)).toBe(false);
    expect(deriveDropOpen(23, 59, CUTOFF)).toBe(false);
  });

  it("opens again at midnight, for the next morning", () => {
    expect(deriveDropOpen(0, 0, CUTOFF)).toBe(true);
  });
});
