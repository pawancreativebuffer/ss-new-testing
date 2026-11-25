import type { PostCommentItem } from "./types";

/**
 * Comments arranged as they are read: each one, then the answers to it.
 *
 * The server keeps a single level (`comment_parent_id`) and returns one flat
 * list, so somebody has to put the answers back under what they answer. Both
 * the phone app and the portal do it; this is the portal's half, kept out of
 * the component so it can be tested on real rows rather than by eye.
 *
 * Nothing is ever dropped. An answer whose parent is missing — deleted, or on
 * a page not loaded — becomes a comment of its own, and an answer to an answer
 * is lifted to sit under the comment the pair belongs to. Both used to vanish:
 * the list only collected answers for comments at the top, so anything hanging
 * off an answer was filtered out of one and never looked for in the other.
 * Losing somebody's words is worse than showing them a level too high.
 */
export interface CommentThread {
  comment: PostCommentItem;
  replies: PostCommentItem[];
}

export function threadComments(
  comments: readonly PostCommentItem[],
): CommentThread[] {
  const byId = new Map(comments.map((c) => [c.id, c]));

  /** The comment this one belongs under, following any chain up to the top. */
  const rootOf = (c: PostCommentItem): PostCommentItem => {
    const seen = new Set<number>([c.id]);
    let current = c;
    while (current.parent_id != null) {
      const parent = byId.get(current.parent_id);
      // A parent that is gone, or a chain that loops, ends the walk here.
      if (!parent || seen.has(parent.id)) break;
      seen.add(parent.id);
      current = parent;
    }
    return current;
  };

  const threads: CommentThread[] = [];
  const index = new Map<number, CommentThread>();
  for (const c of comments) {
    const root = rootOf(c);
    if (root.id === c.id) {
      const thread = { comment: c, replies: [] as PostCommentItem[] };
      threads.push(thread);
      index.set(c.id, thread);
      continue;
    }
    let thread = index.get(root.id);
    if (!thread) {
      thread = { comment: root, replies: [] };
      threads.push(thread);
      index.set(root.id, thread);
    }
    thread.replies.push(c);
  }
  return threads;
}
