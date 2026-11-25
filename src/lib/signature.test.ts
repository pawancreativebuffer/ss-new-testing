import { describe, expect, it } from "vitest";

import { isSignatureDataUri, normalizeSignature } from "./signature";

// A valid-looking PNG data-URI needs >64 base64 chars after the prefix to pass the
// "blank canvas" guard.
const LONG_B64 = "A".repeat(100);
const VALID = `data:image/png;base64,${LONG_B64}`;

describe("isSignatureDataUri", () => {
  it("accepts a non-trivial PNG/JPEG data-URI", () => {
    expect(isSignatureDataUri(VALID)).toBe(true);
    expect(isSignatureDataUri(`data:image/jpeg;base64,${LONG_B64}`)).toBe(true);
  });

  it("rejects empty, null, and non-data-URI values", () => {
    expect(isSignatureDataUri(null)).toBe(false);
    expect(isSignatureDataUri(undefined)).toBe(false);
    expect(isSignatureDataUri("")).toBe(false);
    expect(isSignatureDataUri("not a data uri")).toBe(false);
  });

  it("rejects a blank-canvas (too few base64 bytes)", () => {
    expect(isSignatureDataUri("data:image/png;base64,AAAA")).toBe(false);
  });
});

describe("normalizeSignature", () => {
  it("trims a valid signature", () => {
    expect(normalizeSignature(`  ${VALID}  `)).toBe(VALID);
  });

  it("returns null for invalid input", () => {
    expect(normalizeSignature("data:image/png;base64,AAAA")).toBeNull();
    expect(normalizeSignature(null)).toBeNull();
  });
});
