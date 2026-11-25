import { describe, expect, it } from "vitest";

import { postActivityReceiver, postLikeKey } from "./post-activity";

/**
 * The bug this covers: liking or commenting on a post told nobody. The office
 * liked and wrote under a teacher's photograph and the teacher found out only
 * by scrolling past it. The poster is told now — and only the poster.
 */
describe("postActivityReceiver", () => {
  it("tells the person who posted it", () => {
    expect(postActivityReceiver(2, 504)).toBe(504);
  });

  it("tells nobody when you react to your own post", () => {
    expect(postActivityReceiver(504, 504)).toBeNull();
  });

  it("tells nobody when the post has no poster on record", () => {
    expect(postActivityReceiver(2, null)).toBeNull();
    expect(postActivityReceiver(2, undefined)).toBeNull();
    expect(postActivityReceiver(2, 0)).toBeNull();
  });

  it("reads a poster id that arrives as a database number", () => {
    // `upload_by` comes back from Prisma as a BigInt-turned-number.
    expect(postActivityReceiver(2, Number(BigInt(504)))).toBe(504);
  });
});

describe("postLikeKey", () => {
  it("is the same for the same person and post, so a re-like is not news", () => {
    expect(postLikeKey(81, 2)).toBe(postLikeKey(81, 2));
  });

  it("differs by post and by person", () => {
    expect(postLikeKey(81, 2)).not.toBe(postLikeKey(82, 2));
    expect(postLikeKey(81, 2)).not.toBe(postLikeKey(81, 3));
  });

  it("cannot be mistaken for a longer id when matched as a substring", () => {
    // The row is found by `contains`, so post 8 must not match post 81.
    expect(`"dedupe":"${postLikeKey(81, 2)}"`).not.toContain(
      `"dedupe":"${postLikeKey(8, 2)}"`,
    );
  });
});
