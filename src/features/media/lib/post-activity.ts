/**
 * Who hears that somebody liked or commented on a post.
 *
 * The person who posted it, and only them. Nobody was told anything about a
 * heart or a comment, in this app or the one before it, so a member of staff
 * whose photograph the office had liked and written under found out by
 * scrolling past it. The poster is the one person the reaction is to; the
 * child's family and the rest of the school are not, and are left alone.
 *
 * Never yourself: liking or commenting on your own post tells you nothing.
 */

/** The poster, when there is somebody other than the actor to tell. */
export function postActivityReceiver(
  actorId: number,
  uploaderId: number | null | undefined,
): number | null {
  const uploader = uploaderId == null ? NaN : Number(uploaderId);
  if (!Number.isFinite(uploader) || uploader <= 0) return null;
  return uploader === actorId ? null : uploader;
}

/**
 * The once-only key for a like.
 *
 * A like can be taken back and given again without anything new having
 * happened — to the poster it is the same person liking the same post — so it
 * is told once. A comment is not keyed: a second comment is a second thing
 * said.
 */
export function postLikeKey(postId: number, actorId: number): string {
  return `post-like:${postId}:${actorId}`;
}
