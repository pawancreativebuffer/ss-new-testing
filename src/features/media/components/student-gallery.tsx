"use client";

/**
 * A student's media, drawn the way the app draws it.
 *
 * One post under another, each the full width of the record — the same
 * photograph at the same size as on the wall. It used to be a three-column
 * grid with a comment box open under every post, which squeezed a picture of a
 * child into a column too narrow to tell which child it was.
 *
 * A badge only when the post is waiting or was turned down: "Approved" on every
 * post is noise. The comment count says how many there are; the wall is where
 * they are read and written.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Heart, MessageCircle, Plus } from "lucide-react";

import { getInitials } from "@/lib/format";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/shared/ui";
import { LoadingImage } from "@/shared/ui/loading-image";

import { getStudentPostsAction } from "../actions";
import type { PostDetail } from "../types";
import { CreatePostDialog } from "./create-post-dialog";

/** Only when it is not simply on the wall — waiting on the office, or refused. */
function StatusBadge({ status }: { status: number | null }) {
  if (status === 1) return null;
  if (status === 0)
    return (
      <Badge className="shrink-0 bg-danger-soft text-danger-foreground">
        REJECTED
      </Badge>
    );
  return (
    <Badge className="shrink-0 bg-warning-soft text-warning-foreground">
      PENDING
    </Badge>
  );
}

/** Best-effort video detection from the file name/url extension. */
function isVideo(url: string | null, name: string | null): boolean {
  const s = `${url ?? ""} ${name ?? ""}`.toLowerCase();
  return /\.(mp4|mov|webm|m4v|avi|mkv|ogg)(\?|#|$|\s)/.test(s);
}

function PostCard({ post }: { post: PostDetail }) {
  return (
    <article className="border-t border-border py-4 first:border-t-0 first:pt-0">
      <div className="space-y-3">
        <div className="flex items-center gap-2.5">
          <Avatar className="size-9 shrink-0">
            <AvatarFallback>{getInitials(post.uploaded_by)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-[14px] font-bold">
              {post.uploaded_by ?? "Super School"}
            </p>
            <p className="truncate text-[12px] text-muted-foreground">
              {post.created_at ?? "Just now"}
            </p>
          </div>
          <StatusBadge status={post.status} />
        </div>

        {post.description?.trim() ? (
          <p className="text-[14px] leading-6">{post.description}</p>
        ) : null}

        {post.status === 0 && post.reason?.trim() ? (
          <p className="text-xs text-destructive">{post.reason}</p>
        ) : null}

        {post.medias.length > 0 ? (
          <div className="grid gap-2">
            {post.medias.map((m) =>
              m.url ? (
                isVideo(m.url, m.name) ? (
                  <video
                    key={m.id}
                    src={m.url}
                    controls
                    className="w-full rounded-chip border"
                  />
                ) : (
                  <LoadingImage
                    key={m.id}
                    src={m.url}
                    alt={m.name ?? "media"}
                    fit="natural"
                    className="w-full rounded-chip border"
                  />
                )
              ) : null,
            )}
          </div>
        ) : null}

        {/* How the post has been received — the same two numbers the wall
            carries under a photograph. */}
        <div className="flex items-center gap-4 text-[12px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Heart className="size-3.5" />
            {post.like_count}
          </span>
          <span className="flex items-center gap-1.5">
            <MessageCircle className="size-3.5" />
            {post.comment_count}
          </span>
        </div>
      </div>
    </article>
  );
}

export function StudentGallery({
  kidId,
  studentName,
  /** The school fills the gallery; a family only reads it. */
  canAdd = false,
  /** Off where the caller already draws a title of its own. */
  showHeader = true,
}: {
  kidId: number;
  studentName?: string | null;
  canAdd?: boolean;
  showHeader?: boolean;
}) {
  const [isAdding, setIsAdding] = useState(false);

  const queryKey = ["media", "gallery", kidId];
  const { data: posts = [], isLoading } = useQuery({
    queryKey,
    queryFn: () => getStudentPostsAction(kidId),
  });

  return (
    <>
      {showHeader ? (
        <div className="mb-3 flex items-center gap-2">
          <p className="flex-1 text-[14px] font-bold">Media ({posts.length})</p>
          {canAdd ? (
            <Button
              variant="soft-danger"
              size="sm"
              className="rounded-chip"
              onClick={() => setIsAdding(true)}
            >
              <Plus className="mr-1 size-4" />
              Add media
            </Button>
          ) : null}
        </div>
      ) : null}

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : posts.length === 0 ? (
        <EmptyState
          title="No media yet"
          description="Photos shared with this student's family will appear here."
        />
      ) : (
        <div>
          {posts.map((p) => (
            <PostCard key={p.id} post={p} />
          ))}
        </div>
      )}

      {isAdding ? (
        <CreatePostDialog
          open
          onOpenChange={(open) => {
            if (!open) setIsAdding(false);
          }}
          presetStudent={{ id: kidId, name: studentName ?? null }}
        />
      ) : null}
    </>
  );
}
