"use client";

/**
 * One post on the wall.
 *
 * Built the way people already read a feed: who posted it at the top, the
 * picture big enough to actually look at, and what can be done about it
 * underneath. The one thing an ordinary feed does not have is the badge on the
 * right — this is a school, and whether a photo of a child is the whole
 * school's or only their family's is the most important fact on the card.
 *
 * Several files are a carousel rather than a grid: a grid of thumbnails is how
 * the old gallery showed a birthday, and nobody could see anybody's face in it.
 */
import { useState, useTransition } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Heart,
  Loader2,
  MessageCircle,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useCan } from "@/providers/auth-provider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useOnce } from "@/shared/ui";
import { fileDownloadUrlAction } from "@/features/uploads/actions";

import type { FeedPost } from "../types";
import { PostComments } from "./post-comments";
import { PostMedia } from "./post-media";
import { PostVisibilityBadge } from "./post-visibility-badge";

export function WallPostCard({
  post,
  canModerate,
  onLike,
  onApprove,
  onReject,
  onDelete,
  onUnreachable,
}: {
  post: FeedPost;
  /** The office — it may approve, reject and remove anybody's post. */
  canModerate: boolean;
  onLike: (post: FeedPost, like: boolean) => void;
  /* Approving writes; the card waits for it so the button can go quiet. */
  onApprove: (post: FeedPost) => void | Promise<void>;
  onReject: (post: FeedPost) => void;
  onDelete: (post: FeedPost) => void;
  /** A file here would not load — its signed link has probably expired. */
  onUnreachable?: () => void;
}) {
  const [page, setPage] = useState(0);
  const [showComments, setShowComments] = useState(false);
  /* Liking is Write on Media; Read only sees the count. */
  const canReact = useCan("media", "write") ?? true;
  const [isPending, start] = useTransition();
  const [approve, isApproving] = useOnce(() => onApprove(post));

  const files = post.medias.filter((m) => m.url);
  const current = files[Math.min(page, Math.max(files.length - 1, 0))];
  const pending = post.status == null;
  const rejected = post.status === 0;

  /**
   * Saving a file.
   *
   * The bytes are never read by the page: S3 is asked for a link that answers
   * with `Content-Disposition: attachment`, and the browser is sent to it. The
   * old way fetched the file into a blob first, which the browser refuses
   * across origins unless the bucket allows it — so saving a photograph ended
   * in "that file could not be saved", every time. This also means a long video
   * downloads in the browser's own way, with its own progress, instead of
   * sitting in the page's memory until it is finished.
   */
  const download = () => {
    if (!current?.url) return;
    start(async () => {
      const result = await fileDownloadUrlAction(
        current.url as string,
        current.name,
      );
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const link = document.createElement("a");
      link.href = result.url;
      link.rel = "noopener";
      document.body.append(link);
      link.click();
      link.remove();
    });
  };

  return (
    <article className="overflow-hidden rounded-card-sm border bg-card shadow-card">
      <header className="flex items-center gap-3 px-4 py-3">
        <Avatar className="size-9">
          {post.uploader_image_url ? (
            <AvatarImage
              src={post.uploader_image_url}
              alt={post.uploaded_by ?? ""}
            />
          ) : null}
          <AvatarFallback>
            {getInitials(post.uploaded_by ?? post.student_name)}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">
            {post.uploaded_by ?? "Super School"}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {post.student_name ? `${post.student_name} · ` : ""}
            {post.published_at ?? post.created_at ?? "Just now"}
          </p>
        </div>
        <PostVisibilityBadge post={post} />
      </header>

      {files.length > 0 && current?.url ? (
        <div className="relative">
          <PostMedia
            key={current.id}
            url={current.url}
            name={current.name}
            onUnreachable={onUnreachable}
          />

          {files.length > 1 ? (
            <>
              <CarouselButton
                side="left"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              />
              <CarouselButton
                side="right"
                disabled={page === files.length - 1}
                onClick={() =>
                  setPage((p) => Math.min(files.length - 1, p + 1))
                }
              />
              <div className="absolute inset-x-0 bottom-3 flex justify-center gap-1">
                {files.map((file, index) => (
                  <span
                    key={file.id}
                    className={cn(
                      "h-1.5 rounded-full transition-all",
                      index === page ? "w-4 bg-white" : "w-1.5 bg-white/60",
                    )}
                  />
                ))}
              </div>
            </>
          ) : null}
        </div>
      ) : (
        <div className="flex aspect-square items-center justify-center bg-muted text-xs text-muted-foreground">
          This post has no photos.
        </div>
      )}

      <div className="flex items-center gap-1 px-2 py-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onLike(post, !post.liked)}
          disabled={!canReact}
          aria-label={
            canReact
              ? post.liked
                ? "Unlike this post"
                : "Like this post"
              : `${post.like_count} likes`
          }
        >
          <Heart
            className={cn(
              "size-4",
              post.liked && "fill-destructive text-destructive",
            )}
          />
          <span className={cn("text-xs", post.liked && "text-destructive")}>
            {post.like_count}
          </span>
        </Button>

        <Button
          variant="ghost"
          size="sm"
          onClick={() => setShowComments((open) => !open)}
          aria-label="Comments"
        >
          <MessageCircle className="size-4" />
          <span className="text-xs">{post.comment_count}</span>
        </Button>

        {current?.url ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={download}
            disabled={isPending}
            aria-label="Save this file"
          >
            {/* A file this size takes a moment to be signed for and started —
                the button says so rather than looking ignored. */}
            {isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Download className="size-4" />
            )}
          </Button>
        ) : null}

        <span className="flex-1" />

        {canModerate ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onDelete(post)}
            aria-label="Remove this post"
          >
            <Trash2 className="size-4 text-muted-foreground" />
          </Button>
        ) : null}
      </div>

      {post.description ? (
        <p className="px-4 pb-3 text-sm leading-6">{post.description}</p>
      ) : null}

      {/* Not published: say so, and say why when somebody turned it down. */}
      {pending || rejected ? (
        <p
          className={cn(
            "mx-4 mb-3 rounded-md px-3 py-2 text-xs leading-5",
            rejected
              ? "bg-danger-soft text-danger-foreground"
              : "bg-warning-soft text-warning-foreground",
          )}
        >
          {rejected
            ? `Rejected${post.reason ? ` — ${post.reason}` : "."}`
            : "Waiting for the school office to approve it. No family can see it yet."}
        </p>
      ) : null}

      {/* The office decides here — there is no second screen for it. */}
      {canModerate && pending ? (
        <div className="flex gap-2 px-4 pb-4">
          <Button
            variant="secondary"
            size="sm"
            className="flex-1 bg-success-soft text-success-foreground hover:bg-success-soft/80"
            onClick={approve}
            disabled={isApproving}
          >
            <Check className="mr-1 size-4" /> Approve
          </Button>
          <Button
            variant="secondary"
            size="sm"
            className="flex-1 bg-danger-soft text-danger-foreground hover:bg-danger-soft/80"
            onClick={() => onReject(post)}
          >
            <X className="mr-1 size-4" /> Reject
          </Button>
        </div>
      ) : null}

      {showComments ? (
        <div className="border-t p-4">
          <PostComments postId={post.id} />
        </div>
      ) : null}
    </article>
  );
}

function CarouselButton({
  side,
  disabled,
  onClick,
}: {
  side: "left" | "right";
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={side === "left" ? "Previous file" : "Next file"}
      className={cn(
        "absolute top-1/2 -translate-y-1/2 rounded-full bg-black/45 p-1.5 text-white transition hover:bg-black/65 disabled:opacity-0",
        side === "left" ? "left-3" : "right-3",
      )}
    >
      {side === "left" ? (
        <ChevronLeft className="size-4" />
      ) : (
        <ChevronRight className="size-4" />
      )}
    </button>
  );
}
