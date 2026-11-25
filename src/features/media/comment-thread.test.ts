import { describe, expect, it } from "vitest";

import { threadComments } from "./comment-thread";
import type { PostCommentItem } from "./types";

const c = (
  id: number,
  parent_id: number | null,
  comment = `c${id}`,
): PostCommentItem => ({
  id,
  parent_id,
  user_name: `User ${id}`,
  user_image_url: null,
  comment,
  like_count: 0,
  is_liked: false,
  created_at: null,
});

describe("threadComments", () => {
  it("keeps a flat list flat", () => {
    const out = threadComments([c(1, null), c(2, null)]);
    expect(out.map((t) => t.comment.id)).toEqual([1, 2]);
    expect(out.every((t) => t.replies.length === 0)).toBe(true);
  });

  it("puts an answer under what it answers", () => {
    const out = threadComments([c(1, null), c(2, 1), c(3, null)]);
    expect(out.map((t) => t.comment.id)).toEqual([1, 3]);
    expect(out[0]?.replies.map((r) => r.id)).toEqual([2]);
    expect(out[1]?.replies).toEqual([]);
  });

  it("keeps several answers in the order they were made", () => {
    const out = threadComments([c(1, null), c(2, 1), c(3, 1), c(4, 1)]);
    expect(out).toHaveLength(1);
    expect(out[0]?.replies.map((r) => r.id)).toEqual([2, 3, 4]);
  });

  it("does not lose an answer whose parent is gone", () => {
    // The parent was deleted; the words under it still belong to somebody.
    const out = threadComments([c(1, null), c(2, 99)]);
    expect(out.map((t) => t.comment.id)).toEqual([1, 2]);
  });

  it("shows every comment exactly once", () => {
    const rows = [c(1, null), c(2, 1), c(3, null), c(4, 3), c(5, 99)];
    const out = threadComments(rows);
    const seen = out.flatMap((t) => [
      t.comment.id,
      ...t.replies.map((r) => r.id),
    ]);
    expect(seen.sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it("lifts an answer to an answer, rather than losing it", () => {
    // 3 hangs off 2, which is itself an answer. One level is all there is, so
    // it joins the thread it belongs to instead of vanishing — which is what
    // used to happen: not a root, and not the reply of any root.
    const out = threadComments([c(1, null), c(2, 1), c(3, 2)]);
    expect(out.map((t) => t.comment.id)).toEqual([1]);
    expect(out[0]?.replies.map((r) => r.id)).toEqual([2, 3]);
  });

  it("survives a comment that is its own parent", () => {
    const out = threadComments([c(1, 1), c(2, null)]);
    expect(out.map((t) => t.comment.id).sort()).toEqual([1, 2]);
  });

  it("has nothing to do with an empty list", () => {
    expect(threadComments([])).toEqual([]);
  });
});
