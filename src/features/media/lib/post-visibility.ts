/**
 * Who may read one post, and who may take a comment off it.
 *
 * The wall answers this for a list already — `listFeed` narrows to the
 * reader's own children — but everything that hangs off a *single* post asked
 * nothing at all: its comments, its heart, its gallery. A post id is a small
 * number, so "ask for the post you were shown" was never a lock; the id next
 * along handed back another family's photograph, its caption and the child it
 * is about.
 *
 * The rule is the wall's own, written down once so the two cannot drift apart:
 * the office reads everything; a post with no child on it is the school's and
 * reaches every family; a post about a child is for that child's family and the
 * staff of their room; and nothing the office has not published reaches anybody
 * but the office and whoever uploaded it — a photograph still waiting has been
 * seen by nobody, and a rejected one never will be.
 *
 * A role nobody recognises is left with the school's own published posts and
 * nothing else, which is what the wall already shows them. Reaching a child's
 * photographs takes being that child's family or their teacher, and an account
 * that is neither is neither here.
 */
import { ROLE } from "@/config/constants";

/** A post the office has published. The column holds 0 rejected, NULL waiting. */
export const POST_APPROVED = 1;

export interface PostReader {
  id: number;
  role: number | null | undefined;
  /**
   * The children this reader may see at all — `readableKidIds`, the wall's own
   * scope. `undefined` means every child, which only the office gets.
   */
  scope: number[] | undefined;
}

export interface PostFacts {
  /** The child it is about; `null` is a school-wide post, which belongs to none. */
  kidId: number | null;
  /** 1 approved, 0 rejected, `null` still waiting on the office. */
  status: number | null;
  /** The account that uploaded it. */
  uploadBy: number | null;
}

function isOffice(role: number | null | undefined): boolean {
  return role === ROLE.SCHOOL_ADMIN;
}

export function mayReadPost(reader: PostReader, post: PostFacts): boolean {
  if (isOffice(reader.role)) return true;

  const inScope =
    post.kidId == null ||
    reader.scope === undefined ||
    reader.scope.includes(post.kidId);

  /* Their own upload, whatever it is still waiting for: the queue shows a
     teacher what they sent, and a post they took the photograph for is not
     news to them — while the child is still theirs. A teacher whose child
     moved to another room kept every photograph they had ever posted of them,
     private ones included, long after the child stopped being theirs. */
  if (post.uploadBy != null && post.uploadBy === reader.id && inScope) {
    return true;
  }

  if (post.status !== POST_APPROVED) return false;
  return inScope;
}

/**
 * Removing a comment — the office's, or the person who wrote it.
 *
 * The same line a post already draws. This asked for nothing but a login, so
 * any account could soft-delete any comment on any child's photograph, replies
 * and all, and the row came back with their name on it.
 */
export function mayRemoveComment(
  reader: { id: number; role: number | null | undefined },
  comment: { authorId: number | null },
): boolean {
  if (isOffice(reader.role)) return true;
  return comment.authorId != null && comment.authorId === reader.id;
}
