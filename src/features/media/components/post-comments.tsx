"use client";

/**
 * Comments box for a post — count, list, reply, like, and delete.
 *
 * Threaded one level deep, as the server stores them (`comment_parent_id`) and
 * as the phone app already showed them. This side was a flat list: a reply
 * written on a phone arrived here as another comment in the queue, sitting
 * anywhere but under the thing it was answering.
 */
import { useRef, useState, useTransition } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CornerDownRight, Heart, Send, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { getInitials } from "@/lib/format";
import { useCan } from "@/providers/auth-provider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useOnce } from "@/shared/ui";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";

import {
  addCommentAction,
  deleteCommentAction,
  listCommentsAction,
  toggleCommentLikeAction,
} from "../actions";
import { threadComments } from "../comment-thread";
import type { PostCommentItem } from "../types";

export function PostComments({ postId }: { postId: number }) {
  /* Deleting a comment is Admin on Media for a written role. */
  const canDelete = useCan("media", "admin") ?? true;
  /* Commenting, replying and liking are Write on Media; Read only reads. */
  const canWrite = useCan("media", "write") ?? true;
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  /* A comment is somebody's words; the bin asks before taking them. */
  const [toDelete, setToDelete] = useState<number | null>(null);
  /** The comment being answered, or null for a new one of your own. */
  const [replyTo, setReplyTo] = useState<PostCommentItem | null>(null);
  const [isDeleting, startDeleting] = useTransition();

  const queryKey = ["media", "comments", postId];
  const { data: comments = [] } = useQuery({
    queryKey,
    queryFn: () => listCommentsAction(postId),
  });
  const invalidate = () => queryClient.invalidateQueries({ queryKey });

  /* One level deep, which is all the server records — see `threadComments`. */
  const threads = threadComments(comments);

  /*
   * One like request per comment at a time.
   *
   * The heart does not move until the list comes back, so on a slow connection
   * nothing happens and the heart gets pressed again — and because the server
   * toggles, the second press takes the like straight back off. The ref is true
   * the instant the first press is handled; a press that lands while that one
   * is still in flight is dropped rather than undoing it.
   */
  const likeInFlight = useRef(new Set<number>());

  const like = async (id: number) => {
    if (likeInFlight.current.has(id)) return;
    likeInFlight.current.add(id);
    try {
      await toggleCommentLikeAction(id);
      await invalidate();
    } finally {
      likeInFlight.current.delete(id);
    }
  };

  const confirmDelete = () => {
    const id = toDelete;
    if (id == null) return;
    startDeleting(async () => {
      const res = await deleteCommentAction(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setToDelete(null);
      await invalidate();
    });
  };

  const [submit, isPending] = useOnce(async () => {
    if (!text.trim()) return;
    const res = await addCommentAction({
      post_id: postId,
      comment: text,
      comment_parent_id: replyTo?.id ?? null,
    });
    if (res.ok) {
      setText("");
      setReplyTo(null);
      await invalidate();
    } else {
      toast.error(res.error);
    }
  });

  return (
    <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold">Comments</h4>
        <span className="flex size-5 items-center justify-center rounded-full bg-destructive text-xs font-medium text-white">
          {comments.length}
        </span>
      </div>

      {comments.length === 0 ? (
        <p className="py-2 text-center text-sm text-muted-foreground">
          No comments yet. Be the first to comment!
        </p>
      ) : (
        <ul className="space-y-2">
          {threads.map(({ comment: c, replies }) => (
            <li key={c.id}>
              <Row
                comment={c}
                onReply={canWrite ? () => setReplyTo(c) : undefined}
                canLike={canWrite}
                onLike={() => like(c.id)}
                onDelete={canDelete ? () => setToDelete(c.id) : undefined}
              />
              {/* Answers sit under what they answer, indented by the width of
                  an avatar so the thread reads down the page. */}
              {replies.map((reply) => (
                <div key={reply.id} className="mt-2 pl-9">
                  <Row
                    comment={reply}
                    canLike={canWrite}
                    onLike={() => like(reply.id)}
                    onDelete={
                      canDelete ? () => setToDelete(reply.id) : undefined
                    }
                  />
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}

      {canWrite && replyTo ? (
        <div className="flex items-center gap-2 rounded-control bg-muted px-3 py-2">
          <CornerDownRight className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            Replying to {replyTo.user_name ?? "this comment"}
          </span>
          <button
            type="button"
            onClick={() => setReplyTo(null)}
            aria-label="Cancel reply"
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ) : null}

      {canWrite ? (
        <div className="flex items-center gap-2">
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              replyTo
                ? `Reply to ${replyTo.user_name ?? "this comment"}…`
                : "Write a comment…"
            }
            onKeyDown={(e) => e.key === "Enter" && submit()}
          />
          <Button
            size="icon"
            variant="destructive"
            onClick={submit}
            disabled={isPending || !text.trim()}
          >
            <Send className="size-4" />
          </Button>
        </div>
      ) : null}

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => {
          if (!open) setToDelete(null);
        }}
        title="Delete this comment?"
        description="It disappears for everyone who can see the post."
        confirmLabel="Delete"
        destructive
        loading={isDeleting}
        onConfirm={confirmDelete}
      />
    </div>
  );
}

/**
 * One comment, whether it is the first word or an answer to one.
 *
 * `onReply` is left off for a reply: the server keeps one level, so answering
 * an answer would have nowhere to go.
 */
function Row({
  comment,
  onReply,
  canLike,
  onLike,
  onDelete,
}: {
  comment: PostCommentItem;
  onReply?: () => void;
  /** False for Read on Media: the count shows, the heart does nothing. */
  canLike: boolean;
  onLike: () => void;
  /** Left out when this person may not delete the comment. */
  onDelete?: () => void;
}) {
  return (
    <div className="flex items-start gap-2">
      <Avatar className="size-7">
        {comment.user_image_url ? (
          <AvatarImage
            src={comment.user_image_url}
            alt={comment.user_name ?? ""}
          />
        ) : null}
        <AvatarFallback>{getInitials(comment.user_name)}</AvatarFallback>
      </Avatar>
      <div className="flex-1">
        <p className="text-sm">
          <span className="font-medium">{comment.user_name ?? "User"}</span>{" "}
          {comment.comment}
        </p>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <button
            type="button"
            className="inline-flex items-center gap-1 disabled:opacity-40"
            onClick={onLike}
            disabled={!canLike}
          >
            <Heart
              className={
                comment.is_liked
                  ? "size-3.5 fill-destructive text-destructive"
                  : "size-3.5"
              }
            />
            {comment.like_count}
          </button>
          {onReply ? (
            <button
              type="button"
              className="inline-flex items-center gap-1 hover:text-foreground"
              onClick={onReply}
            >
              <CornerDownRight className="size-3.5" /> Reply
            </button>
          ) : null}
          {onDelete ? (
            <button
              type="button"
              className="inline-flex items-center gap-1 hover:text-destructive"
              onClick={onDelete}
            >
              <Trash2 className="size-3.5" /> Delete
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
