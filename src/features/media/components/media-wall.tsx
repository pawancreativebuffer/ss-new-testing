"use client";

/**
 * The wall — everything the school shares, in one place.
 *
 * The same screen the phone app shows, because a school that looks at its
 * photographs on two devices should not have to learn two products. Newest
 * first, one column of big pictures, a heart and a comment under each, and a
 * badge saying who can see it.
 *
 * Who sees what is the server's decision from beginning to end (`listFeed`);
 * this screen cannot widen it, only ask for a narrower slice of what it is
 * already allowed. There is no search box: a wall is read by scrolling, and
 * the office's filters answer the questions actually worth asking here.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import { BarChart3, Images, Plus, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";

import { ROLE, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { cn } from "@/lib/utils";
import type { PageResult } from "@/server/repositories/_shared";
import { useCan } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDialog } from "@/shared/ui/confirm-dialog";
import { PageHeader } from "@/shared/ui/page-header";

import {
  changePostStatusAction,
  deletePostAction,
  listFeedAction,
  recordViewsAction,
  togglePostLikeAction,
} from "../actions";
import type { FeedPost } from "../types";
import { usePostUploads } from "../use-post-uploads";
import {
  EMPTY_WALL_FILTERS,
  hasWallFilters,
  type WallFilters,
} from "./media-filters-dialog";
import { WallPostCard } from "./wall-post-card";

// Lazy: each is its own chunk, fetched the first time it is opened.
const UploadingPostCard = dynamic(() =>
  import("./uploading-post-card").then((m) => m.UploadingPostCard),
);
const CreatePostDialog = dynamic(() =>
  import("./create-post-dialog").then((m) => m.CreatePostDialog),
);
const MediaFiltersDialog = dynamic(() =>
  import("./media-filters-dialog").then((m) => m.MediaFiltersDialog),
);
const MediaInsightsDialog = dynamic(() =>
  import("./media-insights-dialog").then((m) => m.MediaInsightsDialog),
);
const PostStatusDialog = dynamic(() =>
  import("./post-status-dialog").then((m) => m.PostStatusDialog),
);

type FeedTab = "all" | "private" | "public" | "pending" | "rejected";

/** Where each pile lives — the sidebar's menu points at the same three. */
const TAB_HREFS: Partial<Record<FeedTab, string>> = {
  all: ROUTES.schoolAdmin.media,
  pending: ROUTES.schoolAdmin.mediaWaiting,
  rejected: ROUTES.schoolAdmin.mediaRejected,
};

/**
 * Which tabs a person gets — the app's own rule.
 *
 * A teacher reads the wall; they do not work a queue on it. Waiting and
 * Rejected are the office's two piles; what a teacher sent and what became of
 * it is on their own dashboard. So the wall stays what it is for them: the
 * photographs the school has published, one list and no tab row above it.
 */
function tabsFor(role: Role | number | undefined) {
  if (role === ROLE.TEACHER) return [{ key: "all", label: "All" }] as const;
  return [
    { key: "all", label: "All" },
    { key: "pending", label: "Waiting" },
    { key: "rejected", label: "Rejected" },
  ] as const;
}

const PAGE_SIZE = 10;

export function MediaWall({
  role,
  tab = "all",
}: {
  role: Role | number;
  /** Which pile this route is. */
  tab?: FeedTab;
}) {
  const queryClient = useQueryClient();
  const isOffice = role === ROLE.SCHOOL_ADMIN;
  /* Posting: staff, or a written role with Write on Media. Families do not
     post — the school does. */
  const canPost = useCan("media", "write") ?? role !== ROLE.PARENT;
  const [filters, setFilters] = useState<WallFilters>(EMPTY_WALL_FILTERS);
  const [isFiltering, setIsFiltering] = useState(false);
  const [isComposing, setIsComposing] = useState(false);
  const [showInsights, setShowInsights] = useState(false);
  const [rejecting, setRejecting] = useState<FeedPost | null>(null);

  const feedKey = ["media", "feed", tab, isOffice ? filters : {}] as const;

  const list = useInfiniteQuery({
    queryKey: feedKey,
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      listFeedAction({
        page: pageParam,
        pageSize: PAGE_SIZE,
        tab,
        ...(isOffice
          ? {
              room_id: filters.roomId ?? undefined,
              kid_id: filters.kidId ?? undefined,
              uploader_id: filters.uploaderId ?? undefined,
              from: filters.from || undefined,
              to: filters.to || undefined,
            }
          : {}),
      }),
    getNextPageParam: (last: PageResult<FeedPost>, all) => {
      const loaded = all.reduce((n, page) => n + page.items.length, 0);
      return loaded < last.total ? last.page + 1 : undefined;
    },
  });

  /*
   * Links wear out; the wall asks for new ones.
   *
   * A photograph is read from S3 through a link signed for an hour. A wall left
   * open longer than that is holding links that have since expired, and the
   * picture breaks where it stands the next time the browser has to fetch it.
   * One refetch brings every link back; once a minute at the very most, so a
   * file that is genuinely gone cannot turn into a request per card.
   */
  const lastRefresh = useRef(0);
  const refreshLinks = useCallback(() => {
    const now = Date.now();
    if (now - lastRefresh.current < 60_000) return;
    lastRefresh.current = now;
    void list.refetch();
  }, [list]);

  /*
   * The post a notification was about.
   *
   * "A new photo of your child" used to open the top of the wall and leave the
   * reader to find it among everything else posted that day. The id travels in
   * the address; the wall scrolls to it, and keeps asking for the next page
   * while it is not among the ones loaded — a post from last week is a few
   * pages down, not missing.
   */
  const focusPostId = Number(useSearchParams().get("post") ?? 0);
  const focused = useRef(false);

  const posts = useMemo(
    () => list.data?.pages.flatMap((page) => page.items) ?? [],
    [list.data],
  );

  /*
   * Posts still going up, standing where they will stand.
   *
   * The dialog hands them over and closes; each is drawn at the top of the wall
   * with its own progress on the picture, the way a chat draws a photograph,
   * and is replaced by the real card when the server answers.
   */
  const uploads = usePostUploads(async () => {
    /*
     * Said out loud, because the two roles are not doing the same thing.
     *
     * An admin's post is live the moment it lands; a teacher's goes to the
     * office first, and a card appearing with no word about that reads as
     * published.
     */
    toast.success(isOffice ? "Posted." : "Sent to the office for approval.");
    await queryClient.invalidateQueries({ queryKey: ["media"] });
  });

  useEffect(() => {
    if (!focusPostId || focused.current) return;

    const here = posts.some((post) => post.id === focusPostId);
    if (!here) {
      /* Not on the pages read so far — read one more and look again. */
      if (list.hasNextPage && !list.isFetchingNextPage)
        void list.fetchNextPage();
      return;
    }

    focused.current = true;
    const node = document.getElementById(`post-${focusPostId}`);
    node?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focusPostId, posts, list]);

  /* --------------------------------- views --------------------------------- */

  /*
   * A post counts as seen once it has actually been on screen.
   *
   * The ids pile up and go in one request a moment later — a wheel passes ten
   * cards in a few seconds, and ten requests for that would cost the school
   * more than the pictures do.
   */
  const seen = useRef(new Set<number>());
  const pendingViews = useRef(new Set<number>());
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushViews = useCallback(() => {
    const batch = [...pendingViews.current];
    pendingViews.current.clear();
    if (batch.length === 0) return;
    batch.forEach((id) => seen.current.add(id));
    void recordViewsAction({ post_ids: batch }).catch(() => {
      batch.forEach((id) => seen.current.delete(id));
    });
  }, []);

  const markSeen = useCallback(
    (id: number) => {
      if (seen.current.has(id) || pendingViews.current.has(id)) return;
      pendingViews.current.add(id);
      if (flushTimer.current) clearTimeout(flushTimer.current);
      flushTimer.current = setTimeout(flushViews, 1500);
    },
    [flushViews],
  );

  // Whatever is still waiting when the wall goes away is sent anyway.
  useEffect(
    () => () => {
      if (flushTimer.current) clearTimeout(flushTimer.current);
      flushViews();
    },
    [flushViews],
  );

  /* -------------------------------- actions -------------------------------- */

  const patchPost = (postId: number, change: (post: FeedPost) => FeedPost) => {
    queryClient.setQueryData<InfiniteData<PageResult<FeedPost>>>(
      feedKey,
      (current) =>
        current
          ? {
              ...current,
              pages: current.pages.map((page) => ({
                ...page,
                items: page.items.map((item) =>
                  item.id === postId ? change(item) : item,
                ),
              })),
            }
          : current,
    );
  };

  /*
   * One like request per post at a time.
   *
   * A heart is clicked the way a heart is clicked — several times, fast. The
   * server settles the truth on its side; this keeps one question outstanding
   * and remembers the last thing that was asked for, so a double click still
   * ends where the person meant it to.
   */
  const likeInFlight = useRef(new Set<number>());
  const likeWanted = useRef(new Map<number, boolean>());
  /* The callback calls itself when a queued click is waiting; a ref is how it
     reaches the current version of itself without being a forward reference. */
  const toggleLikeRef = useRef<(post: FeedPost, want: boolean) => void>(null);

  const toggleLike = useCallback(
    (post: FeedPost, want: boolean) => {
      patchPost(post.id, (current) => ({
        ...current,
        liked: want,
        like_count: Math.max(0, current.like_count + (want ? 1 : -1)),
      }));

      if (likeInFlight.current.has(post.id)) {
        likeWanted.current.set(post.id, want);
        return;
      }
      likeInFlight.current.add(post.id);

      void togglePostLikeAction(post.id, want)
        .then((result) => {
          if (!result.ok) {
            patchPost(post.id, (current) => ({
              ...current,
              liked: post.liked,
              like_count: post.like_count,
            }));
          }
        })
        .finally(() => {
          likeInFlight.current.delete(post.id);
          const next = likeWanted.current.get(post.id);
          likeWanted.current.delete(post.id);
          const settled = queryClient
            .getQueryData<InfiniteData<PageResult<FeedPost>>>(feedKey)
            ?.pages.flatMap((page) => page.items)
            .find((item) => item.id === post.id);
          if (next !== undefined && settled && settled.liked !== next) {
            toggleLikeRef.current?.(settled, next);
          }
        });
    },
    // `feedKey` is derived from tab + filters, both in the deps of the render
    // that produced this callback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queryClient, tab, filters],
  );
  useEffect(() => {
    toggleLikeRef.current = toggleLike;
  }, [toggleLike]);

  const refreshWall = () =>
    queryClient.invalidateQueries({ queryKey: ["media"] });

  const approve = async (post: FeedPost) => {
    const result = await changePostStatusAction({ id: post.id, status: 1 });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success("Post approved.");
    await refreshWall();
  };

  /*
   * A post is somebody's photographs of somebody's child; the bin asks first.
   *
   * It used to delete on the click, from a grid where the next post sits a few
   * pixels away.
   */
  const [toRemove, setToRemove] = useState<FeedPost | null>(null);
  const [isRemoving, startRemoving] = useTransition();

  const remove = () => {
    const post = toRemove;
    if (!post) return;
    startRemoving(async () => {
      const result = await deletePostAction(post.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Post removed.");
      setToRemove(null);
      await refreshWall();
    });
  };

  const tabs = tabsFor(role);
  const narrowed = isOffice && hasWallFilters(filters);

  return (
    <div className="space-y-4">
      {/* The wall's controls live in the page's own heading band: the tabs in
          the middle of it, the office's three buttons on its right. */}
      <PageHeader
        title="Media"
        description="Photos and videos the school shares with families."
        center={
          <nav className="flex flex-wrap items-center justify-center gap-1.5">
            {tabs.map((entry) => (
              /* Links rather than buttons, so the address says which pile is
                 open and the sidebar's menu stays lit under it. The row is
                 unchanged otherwise — same place, same look. */
              <Link
                key={entry.key}
                href={
                  TAB_HREFS[entry.key as FeedTab] ?? ROUTES.schoolAdmin.media
                }
                prefetch={false}
                aria-current={tab === entry.key ? "page" : undefined}
                className={cn(
                  "rounded-control border px-3.5 py-1.5 text-sm font-semibold transition-colors",
                  tab === entry.key
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {entry.label}
              </Link>
            ))}
          </nav>
        }
        actions={
          <>
            {isOffice ? (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setIsFiltering(true)}
                aria-label="Filter posts"
              >
                <SlidersHorizontal
                  className={cn("size-5", narrowed && "text-primary")}
                />
              </Button>
            ) : null}
            {isOffice ? (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setShowInsights(true)}
                aria-label="Insights"
              >
                <BarChart3 className="size-5" />
              </Button>
            ) : null}
            {!canPost ? null : (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setIsComposing(true)}
                aria-label="New post"
              >
                <Plus className="size-6" strokeWidth={2.6} />
              </Button>
            )}
          </>
        }
      />

      <div className="mx-auto w-full max-w-xl space-y-4">
        {uploads.uploads.map((upload) => (
          <UploadingPostCard
            key={upload.id}
            previewUrl={upload.previewUrl}
            isVideo={Boolean(upload.draft.files[0]?.type.startsWith("video"))}
            by={null}
            caption={upload.draft.description}
            progress={upload.progress}
            error={upload.error}
            onRetry={() => uploads.retry(upload)}
            onDismiss={() => uploads.dismiss(upload.id)}
            needsApproval={!isOffice}
          />
        ))}

        {list.isPending ? (
          <>
            <PostSkeleton />
            <PostSkeleton />
          </>
        ) : posts.length === 0 ? (
          <div className="rounded-card-sm border border-border bg-card p-10 text-center shadow-card">
            <Images className="mx-auto size-6 text-muted-foreground" />
            <p className="mt-3 text-sm font-semibold">
              {tab === "pending"
                ? "Nothing waiting"
                : tab === "rejected"
                  ? "Nothing rejected"
                  : "No posts yet"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {narrowed
                ? "Nothing matches what you are looking for."
                : "Share a photo of the day and it appears here."}
            </p>
          </div>
        ) : (
          posts.map((post) => (
            <VisibilityTracker key={post.id} onSeen={() => markSeen(post.id)}>
              {/* The anchor a notification scrolls to — see `focusPostId`. */}
              <div id={`post-${post.id}`} className="scroll-mt-24" />
              <WallPostCard
                post={post}
                canModerate={isOffice}
                onLike={toggleLike}
                onApprove={approve}
                onReject={setRejecting}
                onDelete={setToRemove}
                onUnreachable={refreshLinks}
              />
            </VisibilityTracker>
          ))
        )}

        {/* The next page is asked for as the end comes into view — no button. */}
        {list.hasNextPage ? (
          <VisibilityTracker
            onSeen={() => {
              if (!list.isFetchingNextPage) void list.fetchNextPage();
            }}
          >
            <PostSkeleton />
          </VisibilityTracker>
        ) : null}
      </div>

      {isComposing ? (
        <CreatePostDialog
          open
          onOpenChange={() => setIsComposing(false)}
          canPostSchoolWide={isOffice}
          /* It goes up on whichever pile is being read — a teacher posting
             from Waiting watches it there, which is where it will land. */
          onSubmitDraft={uploads.start}
        />
      ) : null}

      {isFiltering ? (
        <MediaFiltersDialog
          open
          onOpenChange={() => setIsFiltering(false)}
          filters={filters}
          onApply={setFilters}
        />
      ) : null}

      {showInsights ? (
        <MediaInsightsDialog open onOpenChange={() => setShowInsights(false)} />
      ) : null}

      {rejecting ? (
        <PostStatusDialog
          post={rejecting}
          mode="reject"
          open
          onOpenChange={() => setRejecting(null)}
          onDone={() => {
            setRejecting(null);
            void refreshWall();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={toRemove !== null}
        onOpenChange={(open) => {
          if (!open) setToRemove(null);
        }}
        title="Remove this post?"
        description={
          toRemove?.student_name
            ? `${toRemove.student_name}'s photographs go with it, and the family loses them from their own wall.`
            : "The photographs go with it, and every family that could see them loses them from their wall."
        }
        confirmLabel="Remove"
        destructive
        loading={isRemoving}
        onConfirm={remove}
      />
    </div>
  );
}

/** Tells its parent the first time it comes into view. */
function VisibilityTracker({
  onSeen,
  children,
}: {
  onSeen: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const seenRef = useRef(onSeen);
  // Refs are written in an effect, never while rendering.
  useEffect(() => {
    seenRef.current = onSeen;
  }, [onSeen]);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) seenRef.current();
      },
      { threshold: 0.5 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return <div ref={ref}>{children}</div>;
}

function PostSkeleton() {
  return (
    <div className="overflow-hidden rounded-card-sm border border-border bg-card shadow-card">
      <div className="flex items-center gap-3 p-4">
        <Skeleton className="size-9 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3 w-32" />
          <Skeleton className="h-3 w-20" />
        </div>
      </div>
      <Skeleton className="aspect-square w-full rounded-none" />
      <div className="flex gap-3 p-4">
        <Skeleton className="h-4 w-10" />
        <Skeleton className="h-4 w-10" />
      </div>
    </div>
  );
}
