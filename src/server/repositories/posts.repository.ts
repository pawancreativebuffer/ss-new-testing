import "server-only";

import { db } from "@/server/db";
/**
 * Data access for Media/Posts — `posts` + `post_medias` + `post_comments` + `post_likes` +
 * `post_comment_likes` (CLAUDE.md §6). A `post` belongs to a kid (`kid_id`), is uploaded by a
 * staff user (`upload_by`), carries an approval `status` (1 approved, 0 rejected, null pending),
 * and has many media files + comments. Posts/media/comments are soft-deleted.
 */
import type { Prisma } from "@/generated/prisma/client";

import {
  resolveOrderBy,
  skipTake,
  type PageParams,
  type SortParams,
} from "./_shared";

/* ------------------------------ students grid ------------------------------ */

export interface StudentMediaFilters {
  search?: string;
  /** Restrict to these kid ids (teacher room scope). */
  kidIds?: number[];
}

export async function listStudentsWithCounts(
  filters: StudentMediaFilters,
  page: PageParams,
  sort?: SortParams,
) {
  // Only students who actually have media — a gallery browser should not list students with
  // empty galleries. `posts` has no introspected relation to `kids`, so resolve the kid ids
  // that own at least one non-deleted post first. `posts.kid_id` is Int; `kids.id` is BigInt.
  const withMedia = await db.posts.findMany({
    where: { deleted_at: null, kid_id: { not: null } },
    select: { kid_id: true },
    distinct: ["kid_id"],
  });
  const mediaKidIds = withMedia
    .map((p) => p.kid_id)
    .filter((v): v is number => v != null)
    .map((n) => BigInt(n));
  const allowedIds = filters.kidIds
    ? mediaKidIds.filter((id) => filters.kidIds!.some((n) => BigInt(n) === id))
    : mediaKidIds;
  /*
   * A child who has left still has their photographs.
   *
   * This asked for `status: 1`, so the moment a child was made inactive their
   * gallery disappeared from the browser while every post in it stayed on the
   * wall — the same thing that hid them from the filter beside it. The posts
   * are the reason this list exists; whether the child is still enrolled is
   * not. A child who was deleted is another matter, and `deleted_at` is still
   * a hard exclusion.
   */
  const where: Prisma.kidsWhereInput = {
    deleted_at: null,
    id: { in: allowedIds },
    ...(filters.search ? { name: { contains: filters.search } } : {}),
  };
  const orderBy = resolveOrderBy<Prisma.kidsOrderByWithRelationInput>(
    sort,
    { name: (dir) => ({ name: dir }) },
    { id: "desc" },
  );
  const [rows, total] = await Promise.all([
    db.kids.findMany({
      where,
      select: { id: true, name: true, image: true },
      orderBy,
      ...skipTake(page),
    }),
    db.kids.count({ where }),
  ]);
  const counts = await postCountsByKid(rows.map((r) => Number(r.id)));
  return { rows, total, counts };
}

async function postCountsByKid(kidIds: number[]): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  if (kidIds.length === 0) return map;
  const grouped = await db.posts.groupBy({
    by: ["kid_id"],
    where: { kid_id: { in: kidIds }, deleted_at: null },
    _count: { _all: true },
  });
  for (const g of grouped) {
    if (g.kid_id != null) map.set(Number(g.kid_id), g._count._all);
  }
  return map;
}

/** Kid ids in the rooms a teacher (by teachers.id) is assigned to. */
export async function kidIdsInTeacherRooms(
  teacherId: number,
): Promise<number[]> {
  const roomLinks = await db.room_teachers.findMany({
    where: { user_id: BigInt(teacherId), deleted_at: null },
    select: { room_id: true },
  });
  const roomIds = [
    ...new Set(
      roomLinks.map((r) => r.room_id).filter((r): r is bigint => r != null),
    ),
  ];
  if (roomIds.length === 0) return [];
  const kidLinks = await db.room_kids.findMany({
    where: { room_id: { in: roomIds }, deleted_at: null },
    select: { user_id: true },
  });
  return [
    ...new Set(
      kidLinks.map((k) => Number(k.user_id)).filter((n) => Number.isFinite(n)),
    ),
  ];
}

/** The children in a set of rooms — the office's room filter. */
export async function kidIdsInRooms(roomIds: number[]): Promise<number[]> {
  if (roomIds.length === 0) return [];
  const links = await db.room_kids.findMany({
    where: {
      room_id: { in: roomIds.map((id) => BigInt(id)) },
      deleted_at: null,
    },
    select: { user_id: true },
  });
  return [
    ...new Set(
      links.map((k) => Number(k.user_id)).filter((n) => Number.isFinite(n)),
    ),
  ];
}

/**
 * Of these posts, the ones this reader may actually read.
 *
 * Used before anything is counted against a post: a client that names ids it
 * never saw — or was never allowed to see — must not be able to inflate a
 * post's reach. `undefined` scope is the office, which may read them all.
 */
export async function readablePostIds(
  postIds: number[],
  kidIds: number[] | undefined,
): Promise<number[]> {
  if (postIds.length === 0) return [];
  const rows = await db.posts.findMany({
    where: {
      id: { in: postIds.map((id) => BigInt(id)) },
      deleted_at: null,
      status: 1,
      ...(kidIds ? { OR: [{ kid_id: { in: kidIds } }, { kid_id: null }] } : {}),
    },
    select: { id: true },
  });
  return rows.map((r) => Number(r.id));
}

export function teacherByUserId(userId: number) {
  return db.teachers.findFirst({
    where: { user_id: userId, deleted_at: null },
    select: { id: true },
  });
}

/* ---------------------------------- posts ---------------------------------- */

export interface PostListFilters {
  /** 1 approved, 0 rejected, null pending; undefined = all. */
  status?: number | null;
  uploadBy?: number;
  kidId?: number;
  /** Only these children's posts, and posts about no child. Undefined = no limit. */
  kidIds?: number[];
  search?: string;
}

export async function listPosts(
  filters: PostListFilters,
  page: PageParams,
  sort?: SortParams,
) {
  const where: Prisma.postsWhereInput = {
    deleted_at: null,
    ...(filters.status !== undefined ? { status: filters.status } : {}),
    ...(filters.uploadBy ? { upload_by: filters.uploadBy } : {}),
    ...(filters.kidId ? { kid_id: filters.kidId } : {}),
    ...(filters.search ? { description: { contains: filters.search } } : {}),
    ...(filters.kidIds
      ? { OR: [{ kid_id: { in: filters.kidIds } }, { kid_id: null }] }
      : {}),
  };
  const orderBy = resolveOrderBy<Prisma.postsOrderByWithRelationInput>(
    sort,
    {
      description: (dir) => ({ description: dir }),
      status: (dir) => ({ status: dir }),
      created_at: (dir) => ({ created_at: dir }),
    },
    { id: "desc" },
  );
  const [rows, total] = await Promise.all([
    db.posts.findMany({ where, orderBy, ...skipTake(page) }),
    db.posts.count({ where }),
  ]);
  return { rows, total };
}

/**
 * What the wall shows one person, and in what order.
 *
 * A post with no `kid_id` is the school's — everybody sees it. A post with one
 * is that child's: their parents, the teachers of the room they are in, and the
 * office. That is the whole visibility model, and it needs no column of its own.
 *
 * `published_at` orders it. A post sits pending for as long as the office takes
 * to look at it, so ordering by `created_at` buries a photo approved this
 * morning under one uploaded yesterday. A row without it — written before the
 * column existed, or approved by the old app — falls back to `created_at`; the
 * generated `wall_at` column is that fallback, and the sort uses it.
 */
export interface FeedFilters {
  /** 1 approved, 0 rejected, null pending; undefined = every status. */
  status?: number | null;
  /** Only these children's posts, plus the school's. Undefined = no limit. */
  kidIds?: number[];
  /** Drop the school's posts and keep the children's (a parent's "Private"). */
  excludePublic?: boolean;
  /** Only the school's posts (an admin's "Public"). */
  onlyPublic?: boolean;
  /** Whoever uploaded it — a teacher's own pending queue. */
  uploadBy?: number;
  /** One child, for the admin's filter. */
  kidId?: number;
  search?: string;
  /** Posts published (or, for pending rows, created) on or after this. */
  from?: Date;
  to?: Date;
}

function feedWhere(filters: FeedFilters): Prisma.postsWhereInput {
  const where: Prisma.postsWhereInput = {
    deleted_at: null,
    ...(filters.status !== undefined ? { status: filters.status } : {}),
    ...(filters.uploadBy ? { upload_by: filters.uploadBy } : {}),
    ...(filters.kidId ? { kid_id: filters.kidId } : {}),
    ...(filters.search ? { description: { contains: filters.search } } : {}),
  };

  if (filters.onlyPublic) {
    where.kid_id = null;
  } else if (filters.kidIds) {
    /*
     * A reader's own children (or their rooms'), and the school's posts.
     *
     * `kid_id: null` has to be spelled out as its own branch — a list of ids
     * never matches NULL, so a parent would lose every school-wide post.
     */
    where.OR = filters.excludePublic
      ? [{ kid_id: { in: filters.kidIds } }]
      : [{ kid_id: { in: filters.kidIds } }, { kid_id: null }];
  } else if (filters.excludePublic && !filters.kidId) {
    // Only when no child is named: `kid_id: { not: null }` would overwrite the
    // one child asked for, and the office's "Private" wall for one child came
    // back with every child's posts.
    where.kid_id = { not: null };
  }

  if (filters.from || filters.to) {
    where.created_at = {
      ...(filters.from ? { gte: filters.from } : {}),
      ...(filters.to ? { lte: filters.to } : {}),
    };
  }
  return where;
}

export async function listFeed(filters: FeedFilters, page: PageParams) {
  const where = feedWhere(filters);
  const [rows, total] = await Promise.all([
    db.posts.findMany({
      where,
      // `wall_at` is `published_at`, or `created_at` where the old app approved
      // without one — sorting on `published_at` alone sank those to the end.
      orderBy: [{ wall_at: "desc" }, { id: "desc" }],
      ...skipTake(page),
    }),
    db.posts.count({ where }),
  ]);
  return { rows, total };
}

/** How many posts are waiting, so a tab can carry the number. */
export function countFeed(filters: FeedFilters) {
  return db.posts.count({ where: feedWhere(filters) });
}

export function postsForKid(kidId: number) {
  return db.posts.findMany({
    where: { kid_id: kidId, deleted_at: null },
    orderBy: { id: "desc" },
  });
}

/** A handful of posts by id, in the order the caller asked for them. */
export async function postsByIds(ids: number[]) {
  if (ids.length === 0) return [];
  const rows = await db.posts.findMany({
    where: { id: { in: ids.map((id) => BigInt(id)) }, deleted_at: null },
  });
  const byId = new Map(rows.map((r) => [Number(r.id), r]));
  return ids
    .map((id) => byId.get(id))
    .filter((r): r is (typeof rows)[number] => !!r);
}

export function findPost(id: number) {
  return db.posts.findFirst({ where: { id: BigInt(id), deleted_at: null } });
}

/* ---------------------------------- views ---------------------------------- */

/**
 * Somebody looked at a post.
 *
 * One row per person per post: the row itself is the reach and `view_count`
 * carries the repeats, so a parent opening the same photo six times counts as
 * one person and six impressions. The unique key does the work — an upsert
 * cannot race into two rows.
 */
export async function recordView(postId: number, userId: number, seenAt: Date) {
  await db.post_views.upsert({
    where: {
      post_id_user_id: { post_id: BigInt(postId), user_id: BigInt(userId) },
    },
    update: { view_count: { increment: 1 }, last_seen_at: seenAt },
    create: {
      post_id: BigInt(postId),
      user_id: BigInt(userId),
      view_count: 1,
      first_seen_at: seenAt,
      last_seen_at: seenAt,
    },
  });
}

/**
 * The office's numbers for a stretch of time.
 *
 * Counted from the posts published in the window, not from every view ever
 * recorded: "this month" has to mean this month's work, or a photo from
 * February keeps flattering March.
 */
export async function postsPublishedBetween(from: Date, to: Date) {
  return db.posts.findMany({
    where: {
      deleted_at: null,
      status: 1,
      OR: [
        { published_at: { gte: from, lte: to } },
        { published_at: null, created_at: { gte: from, lte: to } },
      ],
    },
    select: {
      id: true,
      kid_id: true,
      upload_by: true,
      like_count: true,
      published_at: true,
      created_at: true,
    },
  });
}

/** How many posts are still waiting for the office. */
export function countPending() {
  return db.posts.count({ where: { deleted_at: null, status: null } });
}

/**
 * Everybody who has ever posted, by their user id.
 *
 * The office's uploader filter is built from this rather than from the staff
 * roster: the roster answers with staff ids, and a post remembers a *user* id
 * — the same person, a different number — so filtering by the roster's id
 * quietly matches nothing. It is also the shorter, truer list: somebody who
 * has never posted is not worth offering as a filter.
 */
export async function uploaderIds(): Promise<number[]> {
  const rows = await db.posts.groupBy({
    by: ["upload_by"],
    where: { deleted_at: null, upload_by: { not: null } },
  });
  return rows.map((r) => r.upload_by).filter((id): id is number => id != null);
}

/** Comment counts for a set of posts, as a map. */
export async function commentCountMap(postIds: number[]) {
  const map = new Map<number, number>();
  if (postIds.length === 0) return map;
  const rows = await db.post_comments.groupBy({
    by: ["post_id"],
    where: {
      post_id: { in: postIds.map((id) => BigInt(id)) },
      deleted_at: null,
    },
    _count: { _all: true },
  });
  for (const r of rows) map.set(Number(r.post_id), r._count._all);
  return map;
}

/** Real like counts for a set of posts (the column drifts on old rows). */
export async function likeCountMap(postIds: number[]) {
  const map = new Map<number, number>();
  if (postIds.length === 0) return map;
  const rows = await db.post_likes.groupBy({
    by: ["post_id"],
    where: { post_id: { in: postIds.map((id) => BigInt(id)) } },
    _count: { _all: true },
  });
  for (const r of rows) map.set(Number(r.post_id), r._count._all);
  return map;
}

/** Which room each of these children is in, for grouping. */
export async function roomsForKids(kidIds: number[]) {
  const map = new Map<number, { id: number; name: string | null }>();
  if (kidIds.length === 0) return map;
  const links = await db.room_kids.findMany({
    where: {
      user_id: { in: kidIds.map((id) => BigInt(id)) },
      deleted_at: null,
    },
    select: { user_id: true, room_id: true },
  });
  const roomIds = [
    ...new Set(
      links
        .map((l) => (l.room_id != null ? Number(l.room_id) : null))
        .filter((r): r is number => r != null),
    ),
  ];
  if (roomIds.length === 0) return map;
  const rooms = await db.rooms.findMany({
    where: { id: { in: roomIds } },
    select: { id: true, name: true },
  });
  const roomById = new Map(rooms.map((r) => [Number(r.id), r.name]));
  for (const link of links) {
    if (link.room_id == null) continue;
    map.set(Number(link.user_id), {
      id: Number(link.room_id),
      name: roomById.get(Number(link.room_id)) ?? null,
    });
  }
  return map;
}

/** Reach and impressions for a set of posts. */
/**
 * How many different people looked at any of these posts.
 *
 * Not the sum of each post's viewers — one parent who opened five photos is
 * one person, and adding the posts up made a school of forty families read as
 * a school of two hundred.
 */
export async function distinctViewers(postIds: number[]): Promise<number> {
  if (postIds.length === 0) return 0;
  const rows = await db.post_views.groupBy({
    by: ["user_id"],
    where: { post_id: { in: postIds.map((id) => BigInt(id)) } },
  });
  return rows.length;
}

export async function viewStatsForPosts(postIds: number[]) {
  if (postIds.length === 0)
    return new Map<number, { reach: number; impressions: number }>();
  const rows = await db.post_views.groupBy({
    by: ["post_id"],
    where: { post_id: { in: postIds.map((id) => BigInt(id)) } },
    _count: { _all: true },
    _sum: { view_count: true },
  });
  return new Map(
    rows.map((r) => [
      Number(r.post_id),
      { reach: r._count._all, impressions: r._sum.view_count ?? 0 },
    ]),
  );
}

export async function createPost(data: Prisma.postsUncheckedCreateInput) {
  const row = await db.posts.create({ data, select: { id: true } });
  return Number(row.id);
}

export function updatePost(id: number, data: Prisma.postsUncheckedUpdateInput) {
  return db.posts.update({ where: { id: BigInt(id) }, data });
}

/** Who posted what is still waiting on a kid — told when "approve all" publishes it. */
export async function pendingUploadersForKid(kidId: number): Promise<number[]> {
  const rows = await db.posts.findMany({
    where: { kid_id: kidId, status: null, deleted_at: null },
    select: { upload_by: true },
    distinct: ["upload_by"],
  });
  return rows.map((r) => Number(r.upload_by ?? 0)).filter((id) => id > 0);
}

/**
 * Bulk-approve all pending posts for a kid (Daily Activity "approve all media").
 *
 * Published here as well, and not only marked approved. The wall is ordered by
 * `published_at`, so a post approved this way carried none and sank below every
 * post that had one — approved, visible to nobody scrolling, and looking for
 * all the world as though the approval had not happened. Only pending rows are
 * touched, and a pending row has never been published, so there is nothing to
 * preserve.
 */
export function bulkApproveForKid(kidId: number, actorId: number | null) {
  const now = new Date();
  return db.posts.updateMany({
    where: { kid_id: kidId, status: null, deleted_at: null },
    data: {
      status: 1,
      aproved_by: actorId ?? null,
      published_at: now,
      updated_at: now,
    },
  });
}

export function softDeletePost(id: number, actorId: number | null) {
  return db.posts.update({
    where: { id: BigInt(id) },
    data: {
      deleted_at: new Date(),
      deleted_by: actorId ? BigInt(actorId) : null,
    },
  });
}

export function togglePostLikeRow(postId: number, userId: number) {
  return db.post_likes.findFirst({
    where: { post_id: BigInt(postId), user_id: BigInt(userId) },
  });
}

/**
 * Like or unlike, done once and counted exactly.
 *
 * Two taps in the same second used to be two requests that both looked, both
 * saw no like, and both wrote one — leaving a post liked twice by one person
 * and a counter that climbed to 3 for a single family, or fell below zero on
 * the way back down. So the whole thing happens inside one transaction that
 * takes the post's row first: whichever request gets there second waits, then
 * sees what the first one did.
 *
 * The count is not nudged up and down either. It is set to what is actually in
 * `post_likes`, which means every call also repairs whatever the old
 * increment/decrement pair had already got wrong on that row.
 */
export async function setPostLike(
  postId: number,
  userId: number,
  like: boolean,
): Promise<{ liked: boolean; like_count: number }> {
  return db.$transaction(async (tx) => {
    // Serialises the two requests against each other — nothing else here can
    // hold this row while the second one decides what to write.
    await tx.$queryRaw`SELECT id FROM posts WHERE id = ${postId} FOR UPDATE`;

    await tx.post_likes.deleteMany({
      where: { post_id: BigInt(postId), user_id: BigInt(userId) },
    });
    if (like) {
      const now = new Date();
      await tx.post_likes.create({
        data: {
          post_id: BigInt(postId),
          user_id: BigInt(userId),
          like: 1,
          created_at: now,
          updated_at: now,
        },
      });
    }

    const count = await tx.post_likes.count({
      where: { post_id: BigInt(postId) },
    });
    await tx.posts.update({
      where: { id: BigInt(postId) },
      data: { like_count: count },
    });
    return { liked: like, like_count: count };
  });
}

export async function likedPostIds(
  postIds: number[],
  userId: number,
): Promise<Set<number>> {
  if (postIds.length === 0) return new Set();
  const rows = await db.post_likes.findMany({
    where: {
      post_id: { in: postIds.map((n) => BigInt(n)) },
      user_id: BigInt(userId),
    },
    select: { post_id: true },
  });
  return new Set(rows.map((r) => Number(r.post_id)));
}

/* --------------------------------- media ----------------------------------- */

export async function createPostMedia(
  data: Prisma.post_mediasUncheckedCreateInput,
) {
  const row = await db.post_medias.create({ data, select: { id: true } });
  return Number(row.id);
}

export function attachMediasToPost(mediaIds: number[], postId: number) {
  return db.post_medias.updateMany({
    where: { id: { in: mediaIds.map((n) => BigInt(n)) } },
    data: { post_id: BigInt(postId) },
  });
}

export async function mediasForPosts(
  postIds: number[],
): Promise<
  Map<
    number,
    { id: number; media_name: string | null; media_url: string | null }[]
  >
> {
  const map = new Map<
    number,
    { id: number; media_name: string | null; media_url: string | null }[]
  >();
  if (postIds.length === 0) return map;
  const rows = await db.post_medias.findMany({
    where: { post_id: { in: postIds.map((n) => BigInt(n)) } },
    select: { id: true, post_id: true, media_name: true, media_url: true },
    orderBy: { id: "asc" },
  });
  for (const r of rows) {
    const pid = Number(r.post_id);
    const list = map.get(pid) ?? [];
    list.push({
      id: Number(r.id),
      media_name: r.media_name,
      media_url: r.media_url,
    });
    map.set(pid, list);
  }
  return map;
}

export async function mediaCountsByPost(
  postIds: number[],
): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  if (postIds.length === 0) return map;
  const grouped = await db.post_medias.groupBy({
    by: ["post_id"],
    where: { post_id: { in: postIds.map((n) => BigInt(n)) } },
    _count: { _all: true },
  });
  for (const g of grouped) {
    if (g.post_id != null) map.set(Number(g.post_id), g._count._all);
  }
  return map;
}

/* -------------------------------- comments --------------------------------- */

export function listComments(postId: number) {
  return db.post_comments.findMany({
    where: { post_id: BigInt(postId), deleted_at: null },
    orderBy: { id: "asc" },
  });
}

export function commentCountsByPost(postIds: number[]) {
  return db.post_comments.groupBy({
    by: ["post_id"],
    where: { post_id: { in: postIds.map((n) => BigInt(n)) }, deleted_at: null },
    _count: { _all: true },
  });
}

export async function createComment(
  data: Prisma.post_commentsUncheckedCreateInput,
) {
  const row = await db.post_comments.create({ data, select: { id: true } });
  return Number(row.id);
}

export function findComment(id: number) {
  return db.post_comments.findFirst({
    where: { id: BigInt(id), deleted_at: null },
  });
}

/** Marks a comment and its replies deleted — a reply outlives nothing. */
export async function deleteComment(id: number) {
  await db.post_comments.updateMany({
    where: {
      OR: [{ id: BigInt(id) }, { comment_parent_id: BigInt(id) }],
      deleted_at: null,
    },
    data: { deleted_at: new Date() },
  });
}

export function findCommentLike(commentId: number, userId: number) {
  return db.post_comment_likes.findFirst({
    where: { post_comment_id: BigInt(commentId), user_id: BigInt(userId) },
  });
}

/**
 * Like or unlike a comment, done once and counted exactly.
 *
 * The same story as a post's like, and the same cure: two fast taps used to be
 * two requests that both saw no like and both wrote one, leaving a comment
 * liked twice by one person — and a counter nudged up and down until it read
 * -1 under a filled heart. Everything happens inside one transaction that takes
 * the comment's row first, and the count is set to what is actually in
 * `post_comment_likes`, which also repairs whatever the old pair got wrong.
 *
 * `like` left out means "toggle" — what the legacy endpoint does, decided here
 * rather than by the caller, so two taps cannot both read "not liked yet".
 */
export async function setCommentLike(
  commentId: number,
  postId: number,
  userId: number,
  like?: boolean,
): Promise<{ liked: boolean; like_count: number }> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM post_comments WHERE id = ${commentId} FOR UPDATE`;

    const existing = await tx.post_comment_likes.findFirst({
      where: {
        post_comment_id: BigInt(commentId),
        user_id: BigInt(userId),
      },
      select: { id: true },
    });
    const next = like ?? existing == null;

    await tx.post_comment_likes.deleteMany({
      where: { post_comment_id: BigInt(commentId), user_id: BigInt(userId) },
    });
    if (next) {
      const now = new Date();
      await tx.post_comment_likes.create({
        data: {
          post_comment_id: BigInt(commentId),
          post_id: BigInt(postId),
          user_id: BigInt(userId),
          like: 1,
          created_at: now,
          updated_at: now,
        },
      });
    }

    const count = await tx.post_comment_likes.count({
      where: { post_comment_id: BigInt(commentId) },
    });
    await tx.post_comments.update({
      where: { id: BigInt(commentId) },
      data: { like_count: count },
    });
    return { liked: next, like_count: count };
  });
}

/** Real like counts for a set of comments (the column drifts on old rows). */
export async function commentLikeCountMap(
  commentIds: number[],
): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  if (commentIds.length === 0) return map;
  const rows = await db.post_comment_likes.groupBy({
    by: ["post_comment_id"],
    where: { post_comment_id: { in: commentIds.map((n) => BigInt(n)) } },
    _count: { _all: true },
  });
  for (const r of rows) map.set(Number(r.post_comment_id), r._count._all);
  return map;
}

export async function likedCommentIds(
  commentIds: number[],
  userId: number,
): Promise<Set<number>> {
  if (commentIds.length === 0) return new Set();
  const rows = await db.post_comment_likes.findMany({
    where: {
      post_comment_id: { in: commentIds.map((n) => BigInt(n)) },
      user_id: BigInt(userId),
    },
    select: { post_comment_id: true },
  });
  return new Set(rows.map((r) => Number(r.post_comment_id)));
}

/* -------------------------------- lookups ---------------------------------- */

export async function kidsByIds(
  ids: number[],
): Promise<Map<number, { name: string | null; image: string | null }>> {
  const map = new Map<number, { name: string | null; image: string | null }>();
  if (ids.length === 0) return map;
  const rows = await db.kids.findMany({
    where: { id: { in: ids.map((n) => BigInt(n)) } },
    select: { id: true, name: true, image: true },
  });
  for (const r of rows) map.set(Number(r.id), { name: r.name, image: r.image });
  return map;
}

export function kidById(id: number) {
  return db.kids.findFirst({
    where: { id: BigInt(id) },
    select: { id: true, name: true, image: true, user_id: true },
  });
}

/** Active kids as `{ value, label }` for the create-post student picker. */
export async function kidOptions(): Promise<
  { value: string; label: string }[]
> {
  const rows = await db.kids.findMany({
    where: { deleted_at: null, status: 1 },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return rows.map((r) => ({ value: String(r.id), label: r.name ?? "—" }));
}

/**
 * The children the wall can be narrowed *to* — a different question.
 *
 * A child who has left keeps every photograph that was ever taken of them, so
 * leaving them out of the filter hid their own wall from the family and the
 * office: the posts were still there and there was no longer any way to ask
 * for them. Composing asks the other question — a post is about a day at
 * school, and somebody who has left is not having one — which is why
 * `kidOptions` above still answers with active children only.
 *
 * `kidIds` is the reader's own scope, so a teacher is offered their rooms and a
 * parent their own children rather than the whole school. `deleted_at` stays a
 * hard exclusion either way.
 */
export async function kidFilterOptions(
  kidIds?: number[],
): Promise<{ value: string; label: string }[]> {
  if (kidIds !== undefined && kidIds.length === 0) return [];
  const rows = await db.kids.findMany({
    where: {
      deleted_at: null,
      ...(kidIds === undefined
        ? {}
        : { id: { in: kidIds.map((id) => BigInt(id)) } }),
    },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return rows.map((r) => ({ value: String(r.id), label: r.name ?? "—" }));
}

export async function usersByIds(
  ids: number[],
): Promise<Map<number, { name: string | null; image: string | null }>> {
  const map = new Map<number, { name: string | null; image: string | null }>();
  if (ids.length === 0) return map;
  const rows = await db.users.findMany({
    where: { id: { in: ids.map((n) => BigInt(n)) } },
    select: { id: true, name: true, image: true },
  });
  for (const r of rows) map.set(Number(r.id), { name: r.name, image: r.image });
  return map;
}
