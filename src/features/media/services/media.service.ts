import "server-only";

/**
 * Media/Posts business logic — student galleries, the approval queue, post creation (upload
 * media → create post), approve/reject, comments + likes. Reproduces the legacy
 * `MediaController` (+ DailyActivity status change) (web + API, CLAUDE.md §6): school-admin/admin
 * posts are auto-approved (status 1), teacher posts start Pending (null); teachers are scoped to
 * their room students / own uploads. Parent FCM on create/approve delivers via the shared
 * `notify()` (in-app row + device push) — Phase 9.
 */
import { ROLE } from "@/config/constants";
import { formatDateTime, uploadUrl } from "@/lib/format";
import { logActivity } from "@/server/audit";
import { canReadKid } from "@/server/auth/kid-access";
import { ApiError } from "@/server/http";
import { can, kidScopeFor } from "@/server/rbac/access";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as attendanceRepo from "@/server/repositories/attendance.repository";
import { alreadyNotified } from "@/server/repositories/notifications.repository";
import * as repo from "@/server/repositories/posts.repository";
import * as recipients from "@/server/repositories/recipients.repository";
import { saveUpload, type Uploadable } from "@/server/storage";
import { resolveMediaUrl } from "@/server/storage/s3.resolver";
import {
  SCREEN,
  screenData,
} from "@/features/notifications/lib/notification-screens";
import { notify } from "@/features/notifications/services/notifications.service";
import type { AuthUser } from "@/types";

import { childScope } from "../lib/child-scope";
import { postActivityReceiver, postLikeKey } from "../lib/post-activity";
import { postMediaKey } from "../lib/post-media-key";
import {
  mayReadPost,
  mayRemoveComment,
  type PostFacts,
} from "../lib/post-visibility";
import type {
  AddCommentInput,
  ChangePostStatusInput,
  CreatePostInput,
  FeedQuery,
  InsightsQuery,
  PostListQuery,
  RecordViewsInput,
} from "../schemas";
import {
  postStatusLabel,
  type FeedPost,
  type InsightRow,
  type MediaInsights,
  type PostCommentItem,
  type PostDetail,
  type PostListItem,
  type StudentMediaItem,
} from "../types";

type PostRow = NonNullable<Awaited<ReturnType<typeof repo.findPost>>>;

const STATUS_MAP: Record<string, number | null | undefined> = {
  all: undefined,
  pending: null,
  approved: 1,
  rejected: 0,
};

/** The screen this service answers for, as the Roles page names it. */
const MEDIA = "media";

/**
 * Whether this person works the media wall as the office does — reviewing
 * everybody's queue, posting to the whole school, picking any room.
 *
 * School Admin always. A written role with Admin on Media, but only when it
 * reaches every student: the office's views are school-wide, and a role kept
 * to its own rooms would otherwise read beyond them.
 */
async function mediaOffice(user: AuthUser): Promise<boolean> {
  if (user.role === ROLE.SCHOOL_ADMIN) return true;
  if (user.role !== ROLE.CUSTOM) return false;
  return (
    (await can(user, MEDIA, "admin")) &&
    (await kidScopeFor(user, MEDIA)) === undefined
  );
}

/**
 * The role a reader is judged as by the visibility rules: the office's when
 * `mediaOffice` says so, otherwise their own.
 */
async function readerRole(user: AuthUser): Promise<number | null> {
  return (await mediaOffice(user)) ? ROLE.SCHOOL_ADMIN : user.role;
}

/**
 * May this person approve or reject a post about this child?
 *
 * The office, or a written role with Admin on Media for a child within its
 * reach — a post to the whole school needs a role that reaches everybody.
 */
async function mayDecidePost(
  user: AuthUser,
  kidId: number | null,
): Promise<boolean> {
  if (user.role === ROLE.SCHOOL_ADMIN) return true;
  if (user.role !== ROLE.CUSTOM) return false;
  if (!(await can(user, MEDIA, "admin"))) return false;
  if (kidId == null) return mediaOffice(user);
  return canReadKid(user, kidId, MEDIA);
}

/**
 * The role the media wall is drawn for. Staff under a written role work it as
 * the office does when `mediaOffice` says so, and as a teacher otherwise.
 */
export async function wallRoleFor(user: AuthUser | null): Promise<number> {
  if (!user) return ROLE.TEACHER;
  if (user.role !== ROLE.CUSTOM) return user.role ?? ROLE.TEACHER;
  return (await mediaOffice(user)) ? ROLE.SCHOOL_ADMIN : ROLE.TEACHER;
}

async function teacherKidScope(user: AuthUser): Promise<number[] | undefined> {
  /* Staff under a written role: the children their role reaches on Media. */
  if (user.role === ROLE.CUSTOM) {
    const kids = await kidScopeFor(user, MEDIA);
    if (kids === undefined) return undefined;
    return kids.length > 0 ? kids : [-1];
  }
  if (user.role !== ROLE.TEACHER) return undefined;
  const teacher = await repo.teacherByUserId(user.id);
  if (!teacher) return [-1];
  const kids = await repo.kidIdsInTeacherRooms(Number(teacher.id));
  return kids.length > 0 ? kids : [-1];
}

/* ----------------------------- students grid ------------------------------- */

export async function listStudentsWithMedia(
  query: PostListQuery & { search?: string },
  user: AuthUser,
): Promise<PageResult<StudentMediaItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const { rows, total, counts } = await repo.listStudentsWithCounts(
    { search: query.search, kidIds: await teacherKidScope(user) },
    page,
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );
  const items: StudentMediaItem[] = rows.map((k) => ({
    kid_id: Number(k.id),
    name: k.name,
    image_url: uploadUrl(k.image),
    post_count: counts.get(Number(k.id)) ?? 0,
  }));
  return pageResult(items, total, page);
}

/* ---------------------------------- feed ----------------------------------- */

/**
 * Which children's posts this person may read.
 *
 * `undefined` means "no limit" — the office. A parent gets their own children,
 * a teacher the children in the rooms they teach. `[-1]` is nobody: a teacher
 * with no room, a parent with no child on file. Saying "nobody" out loud
 * matters — leaving the filter off would hand them the whole school.
 */
async function readableKidIds(user: AuthUser): Promise<number[] | undefined> {
  if (user.role === ROLE.SCHOOL_ADMIN) {
    return undefined;
  }
  if (user.role === ROLE.TEACHER || user.role === ROLE.CUSTOM) {
    return teacherKidScope(user);
  }
  const kids = await attendanceRepo.kidsForParent(user.id);
  const ids = kids.map((k) => Number(k.id));
  return ids.length > 0 ? ids : [-1];
}

/** A post as the visibility rule needs to see it. */
function postFacts(post: PostRow): PostFacts {
  return {
    kidId: post.kid_id != null ? Number(post.kid_id) : null,
    status: post.status,
    uploadBy: post.upload_by != null ? Number(post.upload_by) : null,
  };
}

/**
 * The post behind an id — but only if it is this person's to read.
 *
 * Comments, the heart and a post's own files all used to take the id on trust,
 * so a token and a loop over the numbers read the whole school: captions,
 * children's names and signed links to the photographs themselves. The answer
 * is `null` whether the row is missing or simply not theirs, because which of
 * the two it is tells a stranger something about a child they may not read.
 */
async function readablePost(
  postId: number,
  user: AuthUser,
): Promise<PostRow | null> {
  const post = await repo.findPost(postId);
  if (!post) return null;
  const reader = {
    id: user.id,
    role: await readerRole(user),
    scope: await readableKidIds(user),
  };
  return mayReadPost(reader, postFacts(post)) ? post : null;
}

/** One line, in plain English, for the chip on the card. */
function visibilityNote(
  kidId: number | null,
  studentName: string | null,
): string {
  if (kidId == null) {
    return "Public — everyone at the school can see this post: every family, every staff member and the office.";
  }
  const who = studentName ? `${studentName}'s` : "this student's";
  return `Private — only ${who} parents, the staff of their room and the school office can see this post.`;
}

/**
 * The wall.
 *
 * One endpoint for every role; the tab says what kind of thing to show and the
 * reader's own scope decides how far it reaches. A tab a role has no business
 * with falls back to their "all" rather than erroring — a client that asks the
 * wrong thing should see their own wall, not a failure.
 */
export async function listFeed(
  query: FeedQuery,
  user: AuthUser,
): Promise<PageResult<FeedPost>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const isOffice = await mediaOffice(user);
  const scope = await readableKidIds(user);

  const filters: repo.FeedFilters = {
    kidIds: scope,
    search: query.search,
    from: query.from ? new Date(query.from) : undefined,
    to: query.to ? new Date(`${query.to}T23:59:59`) : undefined,
  };

  switch (query.tab) {
    case "private":
      // A family's own posts, without the school's notices in between.
      filters.status = 1;
      filters.excludePublic = true;
      break;
    case "public":
      filters.status = 1;
      filters.onlyPublic = true;
      break;
    case "pending":
    case "rejected": {
      filters.status = query.tab === "pending" ? null : 0;
      // The office reviews everybody's; anyone else sees only what they sent.
      if (!isOffice) filters.uploadBy = user.id;
      break;
    }
    default:
      // Everything that has been published, theirs and the school's.
      filters.status = 1;
  }

  /*
   * The office's own filters — a room, a child, an uploader.
   *
   * A room narrows to the children in it, which is why it lands in the same
   * `kidIds` the audience uses: one place decides who a query can reach.
   */
  if (isOffice) {
    if (query.room_id) {
      const kids = await repo.kidIdsInRooms([query.room_id]);
      filters.kidIds = kids.length > 0 ? kids : [-1];
      filters.excludePublic = true;
    }
    if (query.uploader_id) filters.uploadBy = query.uploader_id;
  }

  /*
   * One child, for anybody who may already see them.
   *
   * A room and an uploader are the office's — a teacher's wall is one room's
   * worth of children already, and who took the photograph is not their
   * business. Narrowing to *one* of their own children is, and it is safe on
   * its own terms: the scope above still holds, so asking for a child from
   * another room simply returns nothing rather than that child's photographs.
   *
   * On "all" that narrowing has to leave the school's own posts in. A family
   * with two children was reading one child's wall and finding the other's
   * photographs on it, because "all" meant every child they have — so the
   * switcher said one name while the wall below it held two. Asked for a child,
   * "all" is now that child's: their own posts and the school's, which belong
   * to no child and reach every family. A child they may not see is asked for
   * as before and answers with nothing.
   *
   * The office keeps the exact filter. They pick a child out of a sheet to see
   * that child, and folding the school's notices into the answer would bury
   * what they went looking for.
   */
  if (query.kid_id) {
    const asked = childScope({
      tab: query.tab,
      isOffice,
      kidId: query.kid_id,
      scope,
    });
    if (asked.kind === "exact") filters.kidId = asked.kidId;
    else if (asked.kind === "withSchool") filters.kidIds = asked.kidIds;
    else {
      filters.kidIds = [-1];
      filters.excludePublic = true;
    }
  }

  const { rows, total } = await repo.listFeed(filters, page);
  return pageResult(await mapFeed(rows, user), total, page);
}

/** The cards themselves: media, counts, who liked it, and the visibility line. */
async function mapFeed(rows: PostRow[], user: AuthUser): Promise<FeedPost[]> {
  const base = await mapPosts(rows);
  const ids = rows.map((r) => Number(r.id));
  const [mediaMap, commentCounts, liked, senders] = await Promise.all([
    repo.mediasForPosts(ids),
    repo.commentCountsByPost(ids),
    repo.likedPostIds(ids, user.id),
    repo.usersByIds(
      rows.map((r) => r.upload_by).filter((n): n is number => n != null),
    ),
  ]);
  const commentCountMap = new Map(
    commentCounts.map((g) => [Number(g.post_id), g._count._all]),
  );
  const likedSet = new Set(liked);

  return Promise.all(
    base.map(async (post, index) => {
      const row = rows[index];
      const sender =
        row?.upload_by != null ? senders.get(row.upload_by) : undefined;
      return {
        ...post,
        medias: await signMedias(mediaMap.get(post.id) ?? []),
        comment_count: commentCountMap.get(post.id) ?? 0,
        visibility:
          post.kid_id == null ? ("public" as const) : ("private" as const),
        visibility_note: visibilityNote(post.kid_id, post.student_name),
        uploader_image_url: uploadUrl(sender?.image),
        liked: likedSet.has(post.id),
        published_at: row?.published_at
          ? formatDateTime(row.published_at)
          : null,
      };
    }),
  );
}

/** Every file on a post, each with a link signed for this reader, right now. */
async function signMedias(
  rows: { id: number; media_name: string | null; media_url: string | null }[],
): Promise<{ id: number; name: string | null; url: string | null }[]> {
  return Promise.all(
    rows.map(async (m) => ({
      id: m.id,
      name: m.media_name,
      url: await formatPostMediaUrl(m.media_url, m.media_name),
    })),
  );
}

/**
 * Somebody scrolled past these.
 *
 * Only posts they are allowed to read count, so a client cannot inflate a
 * post's reach by naming ids it never saw.
 */
export async function recordViews(
  input: RecordViewsInput,
  user: AuthUser,
): Promise<number> {
  const scope = await readableKidIds(user);
  const allowed = await repo.readablePostIds(input.post_ids, scope);
  const now = new Date();
  for (const id of allowed) await repo.recordView(id, user.id, now);
  return allowed.length;
}

/**
 * The people the office can filter the wall by.
 *
 * Only those who have actually posted, and named by their user id — the id a
 * post carries. Sorted by name so the picker reads like a list of people
 * rather than like a list of database rows.
 */
export async function listUploaders(): Promise<
  { id: number; name: string; image_url: string | null }[]
> {
  const ids = await repo.uploaderIds();
  const users = await repo.usersByIds(ids);
  return ids
    .map((id) => ({
      id,
      name: users.get(id)?.name ?? "Staff",
      image_url: uploadUrl(users.get(id)?.image),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The children the wall can be narrowed to.
 *
 * Deliberately not the create-post picker's list. A child who has left keeps
 * their photographs — the posts do not go anywhere — so dropping them from the
 * filter was dropping the only way back to their wall. Composing is the other
 * question and stays on active children.
 *
 * Read through the asker's own scope, the same one the wall itself uses, so a
 * teacher is offered their rooms and a parent their own children instead of the
 * whole school and a filter that answers with nothing.
 */
export async function filterStudentOptions(
  user: AuthUser,
): Promise<{ value: string; label: string }[]> {
  return repo.kidFilterOptions(await readableKidIds(user));
}

/* -------------------------------- insights --------------------------------- */

/** A date as `YYYY-MM-DD` in the machine's own day, not in UTC. */
function isoDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The first of this month, and this moment — the default window. */
function defaultWindow(): { from: Date; to: Date } {
  const now = new Date();
  return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: now };
}

function rowsFor(
  groups: Map<
    number | null,
    {
      label: string;
      posts: number;
      impressions: number;
      likes: number;
      comments: number;
    }
  >,
): InsightRow[] {
  return [...groups.entries()]
    .map(([id, g]) => ({ id, ...g }))
    .sort((a, b) => b.impressions - a.impressions || b.posts - a.posts);
}

/**
 * What the school got back for what it posted.
 *
 * Impressions is every time a post was looked at; reach is how many different
 * people looked at anything. Both come from `post_views`, which holds one row
 * per person per post — the row is the reach, the count is the repeats. A post
 * with no views yet is still counted as a post, so a quiet month reads as a
 * quiet month rather than as no month at all.
 */
export async function mediaInsights(
  query: InsightsQuery,
): Promise<MediaInsights> {
  const fallback = defaultWindow();
  const from = query.from ? new Date(query.from) : fallback.from;
  const to = query.to ? new Date(`${query.to}T23:59:59`) : fallback.to;

  const posts = await repo.postsPublishedBetween(from, to);
  const roomKidIds = query.room_id
    ? new Set(await repo.kidIdsInRooms([query.room_id]))
    : null;
  const scoped = roomKidIds
    ? posts.filter((p) => p.kid_id != null && roomKidIds.has(p.kid_id))
    : posts;

  const ids = scoped.map((p) => Number(p.id));
  const [views, reach, comments, likes, kids, uploaders, pending] =
    await Promise.all([
      repo.viewStatsForPosts(ids),
      repo.distinctViewers(ids),
      repo.commentCountMap(ids),
      repo.likeCountMap(ids),
      repo.kidsByIds(
        scoped.map((p) => p.kid_id).filter((n): n is number => n != null),
      ),
      repo.usersByIds(
        scoped.map((p) => p.upload_by).filter((n): n is number => n != null),
      ),
      repo.countPending(),
    ]);
  const rooms = await repo.roomsForKids([...kids.keys()]);

  type Group = {
    label: string;
    posts: number;
    impressions: number;
    likes: number;
    comments: number;
  };
  const byRoom = new Map<number | null, Group>();
  const byStudent = new Map<number | null, Group>();
  const byUploader = new Map<number | null, Group>();
  const add = (
    map: Map<number | null, Group>,
    key: number | null,
    label: string,
    impressions: number,
    like: number,
    comment: number,
  ) => {
    const current = map.get(key) ?? {
      label,
      posts: 0,
      impressions: 0,
      likes: 0,
      comments: 0,
    };
    current.posts += 1;
    current.impressions += impressions;
    current.likes += like;
    current.comments += comment;
    map.set(key, current);
  };

  let impressions = 0;
  let likeTotal = 0;
  let commentTotal = 0;

  for (const post of scoped) {
    const id = Number(post.id);
    const view = views.get(id) ?? { reach: 0, impressions: 0 };
    const like = likes.get(id) ?? 0;
    const comment = comments.get(id) ?? 0;
    impressions += view.impressions;
    likeTotal += like;
    commentTotal += comment;
    const kid = post.kid_id != null ? kids.get(post.kid_id) : undefined;
    const room = post.kid_id != null ? rooms.get(post.kid_id) : undefined;
    add(
      byRoom,
      room?.id ?? null,
      room?.name ?? (post.kid_id == null ? "School-wide" : "No room"),
      view.impressions,
      like,
      comment,
    );
    add(
      byStudent,
      post.kid_id,
      kid?.name ?? (post.kid_id == null ? "School-wide" : "Removed child"),
      view.impressions,
      like,
      comment,
    );
    const uploader =
      post.upload_by != null ? uploaders.get(post.upload_by) : undefined;
    add(
      byUploader,
      post.upload_by ?? null,
      uploader?.name ?? "Unknown",
      view.impressions,
      like,
      comment,
    );
  }

  /*
   * The five most-seen posts of the window.
   *
   * Ordered by impressions rather than likes: what the school wants to learn
   * from is what people looked at, and a photo can be watched a hundred times
   * without anybody pressing a heart.
   */
  const topIds = [...ids]
    .sort(
      (a, b) =>
        (views.get(b)?.impressions ?? 0) - (views.get(a)?.impressions ?? 0),
    )
    .slice(0, 5);
  const topRows = await repo.postsByIds(topIds);
  const office: AuthUser = { id: 0, role: ROLE.SCHOOL_ADMIN } as AuthUser;
  const top = await mapFeed(topRows, office);

  return {
    // The window as the school would write it, in its own day — `toISOString`
    // reports the first of the month as the last of the one before it for
    // anybody east of Greenwich.
    from: isoDay(from),
    to: isoDay(to),
    posts: scoped.length,
    impressions,
    reach,
    likes: likeTotal,
    comments: commentTotal,
    pending,
    by_room: rowsFor(byRoom),
    by_student: rowsFor(byStudent).slice(0, 20),
    by_uploader: rowsFor(byUploader),
    top_posts: top,
  };
}

/* -------------------------------- post list -------------------------------- */

async function mapPosts(rows: PostRow[]): Promise<PostListItem[]> {
  const kidIds = rows
    .map((r) => r.kid_id)
    .filter((n): n is number => n != null);
  const senderIds = rows
    .map((r) => r.upload_by)
    .filter((n): n is number => n != null);
  const [kids, senders, mediaCounts, likeCounts] = await Promise.all([
    repo.kidsByIds(kidIds),
    repo.usersByIds(senderIds),
    repo.mediaCountsByPost(rows.map((r) => Number(r.id))),
    // Counted from the likes themselves: the column drifted on old rows, back
    // when a like nudged it up and an unlike nudged it down.
    repo.likeCountMap(rows.map((r) => Number(r.id))),
  ]);
  return rows.map((r) => {
    const kid = r.kid_id != null ? kids.get(r.kid_id) : undefined;
    const sender = r.upload_by != null ? senders.get(r.upload_by) : undefined;
    return {
      id: Number(r.id),
      kid_id: r.kid_id,
      student_name: kid?.name ?? null,
      student_image_url: uploadUrl(kid?.image),
      uploaded_by: sender?.name ?? null,
      description: r.description,
      status: r.status,
      status_label: postStatusLabel(r.status),
      reason: r.reason,
      media_count: mediaCounts.get(Number(r.id)) ?? 0,
      like_count: likeCounts.get(Number(r.id)) ?? 0,
      created_at: r.created_at ? formatDateTime(r.created_at) : null,
    };
  });
}

/**
 * The approval queue, for whoever keeps it.
 *
 * This is the office's own sheet of what is waiting, and a teacher's sheet of
 * what they sent — which is why a teacher is narrowed to their own uploads. It
 * asked for nothing else, so a family's token read every post in the school
 * from it, rejected and still-waiting ones included: every child's name, every
 * caption, and whoever took the photograph.
 *
 * Nobody else has a queue, so nobody else is given one. An empty sheet rather
 * than a refusal: a client that asks for a screen it does not have should find
 * it bare, not broken.
 */
export async function listPosts(
  query: PostListQuery & { search?: string; kidId?: number },
  user: AuthUser,
): Promise<PageResult<PostListItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const isOffice = await mediaOffice(user);
  const staff = user.role === ROLE.TEACHER || user.role === ROLE.CUSTOM;
  if (!isOffice && !staff) return pageResult([], 0, page);
  const status = STATUS_MAP[query.status];
  /* Anyone but the office sees what they sent themselves. */
  const uploadBy = !isOffice ? user.id : undefined;
  /* What they sent, about children who are still theirs — see `mayReadPost`. */
  const kidIds = await teacherKidScope(user);
  const { rows, total } = await repo.listPosts(
    { status, uploadBy, kidId: query.kidId, kidIds, search: query.search },
    page,
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );
  return pageResult(await mapPosts(rows), total, page);
}

/**
 * Join legacy Laravel folder `media_url` (e.g. `storage/app/storage/media/file/Name123/`)
 * and `media_name` (e.g. `1692621707.jpg`) into a full uploadUrl.
 */
/**
 * A link to one media file, signed now.
 *
 * Three shapes live in these two columns. The legacy app wrote a bare filename
 * into `media_name` and kept the folder beside it in `media_url`; the new
 * upload writes the whole key into both; and for a while it wrote a *presigned
 * URL* into `media_url`, which meant the photo went dead an hour after it was
 * posted. All three are reduced to a key here, and the key is signed fresh on
 * every read — the only shape that cannot go stale.
 */
export async function formatPostMediaUrl(
  mediaUrl: string | null | undefined,
  mediaName: string | null | undefined,
): Promise<string | null> {
  const key = postMediaKey(mediaUrl, mediaName);
  // Not ours to sign — a file still living on the old host is passed through.
  if (!key) return uploadUrl(mediaUrl ?? mediaName);
  return resolveMediaUrl(key, { category: "media", expiresIn: 3600 });
}

/**
 * A kid's gallery posts (legacy `getStudentMedia`).
 *
 * The child decides who may open this at all — the office, the staff of their
 * room, their own family — and then the wall's rule decides which of their
 * posts each of those people sees. It took no reader whatsoever: any token
 * could walk the kid ids and collect every child's gallery, freshly signed
 * links and all, waiting and rejected photographs among them.
 */
export async function getStudentPosts(
  kidId: number,
  user: AuthUser,
): Promise<PostDetail[]> {
  if (!(await canReadKid(user, kidId, MEDIA))) {
    throw new ApiError(
      "This student's records are open to their family and their own teachers only.",
      403,
    );
  }
  const reader = {
    id: user.id,
    role: await readerRole(user),
    scope: await readableKidIds(user),
  };
  const rows = (await repo.postsForKid(kidId)).filter((row) =>
    mayReadPost(reader, postFacts(row)),
  );
  const base = await mapPosts(rows);
  const mediaMap = await repo.mediasForPosts(rows.map((r) => Number(r.id)));
  const commentCounts = await repo.commentCountsByPost(
    rows.map((r) => Number(r.id)),
  );
  const commentCountMap = new Map(
    commentCounts.map((g) => [Number(g.post_id), g._count._all]),
  );
  return Promise.all(
    base.map(async (p) => ({
      ...p,
      medias: await signMedias(mediaMap.get(p.id) ?? []),
      comment_count: commentCountMap.get(p.id) ?? 0,
    })),
  );
}

/**
 * One post, if it is this person's to read.
 *
 * The same gate as the comments and the heart beside it: a post id on its own
 * was enough to read any child's photograph, and asking for the one next along
 * cost nothing.
 */
export async function getPost(
  id: number,
  user: AuthUser,
): Promise<PostDetail | null> {
  const row = await readablePost(id, user);
  if (!row) return null;
  const [base] = await mapPosts([row]);
  if (!base) return null;
  const mediaMap = await repo.mediasForPosts([id]);
  const commentCounts = await repo.commentCountsByPost([id]);
  return {
    ...base,
    medias: await signMedias(mediaMap.get(id) ?? []),
    comment_count: commentCounts[0]?._count._all ?? 0,
  };
}

/* --------------------------------- writes ---------------------------------- */

/** Upload one media file (unattached) — legacy `postMediaStore`. Returns the media id. */
export async function uploadMedia(
  studentId: number | undefined,
  file: Uploadable,
  user: AuthUser,
): Promise<number> {
  const kid = studentId ? await repo.kidById(studentId) : null;
  const saved = await saveUpload(file, "media");
  const now = new Date();
  return repo.createPostMedia({
    user_id: kid?.user_id ? BigInt(Number(kid.user_id)) : null,
    media_name: saved.path,
    /*
     * The key, never the signed URL.
     *
     * `saveUpload` hands back a presigned link as a convenience for whoever
     * just uploaded; storing it put a one-hour URL in the database, so every
     * photo went dead an hour after it was posted — and left a live S3
     * signature sitting in a table. The row keeps the key and the link is
     * signed again each time somebody reads the post.
     */
    media_url: saved.path,
    upload_by: user.id,
    created_at: now,
    updated_at: now,
  });
}

export async function createPost(
  input: CreatePostInput,
  user: AuthUser,
): Promise<number> {
  const now = new Date();
  const isOffice = await mediaOffice(user);

  /*
   * No child means the whole school, and only the office may say that.
   *
   * A teacher's post always belongs to the child it is about; a school-wide
   * post reaches every family at once, which is the office's call to make. A
   * teacher who sends no `student_id` is refused rather than quietly published.
   */
  const isSchoolWide = input.student_id == null;
  if (isSchoolWide && !isOffice) {
    throw new ApiError("Only the school office can post to everyone.", 403);
  }

  /*
   * And a post is the school's, about a child the poster has.
   *
   * The door asked only for a signed-in account, so a parent's or a child's
   * own token could file a post against any `student_id` in the school. It
   * lands as pending and cannot reach a family without the office, but it
   * reaches the office's queue under that child's name, and whoever sent it
   * can read it back — so a photograph could be hung on a stranger's record.
   * The app has never offered this: "families do not post, the school does".
   */
  if (!isOffice && user.role !== ROLE.TEACHER && user.role !== ROLE.CUSTOM) {
    throw new ApiError("Only the school posts to the media wall.", 403);
  }
  if (
    !isSchoolWide &&
    !isOffice &&
    !(await canReadKid(user, input.student_id!, MEDIA))
  ) {
    throw new ApiError("That student is not on your roster.", 403);
  }

  const kid = isSchoolWide ? null : await repo.kidById(input.student_id!);
  const autoApprove = isOffice;
  const id = await repo.createPost({
    user_id: kid?.user_id ? BigInt(Number(kid.user_id)) : null,
    kid_id: isSchoolWide ? null : input.student_id,
    title: "Untitled Post",
    description: input.description ?? null,
    status: autoApprove ? 1 : null,
    // The moment it reached anybody. A post waiting for the office has not.
    published_at: autoApprove ? now : null,
    upload_by: user.id,
    created_by: BigInt(user.id),
    created_at: now,
    updated_at: now,
  });
  await repo.attachMediasToPost(input.ids, id);
  await logActivity({
    actorId: user.id,
    model: "Post",
    modelId: id,
    action: "created",
  });
  // FCM (legacy MediaController@storePost): teacher create ⇒ school-admins get "New Post Request.";
  // school-admin create ⇒ the student's parents get "New post added.".
  try {
    if (!autoApprove) {
      await notify({
        receiverUserIds: await recipients.schoolAdminUserIds(),
        title: "New Post Request",
        // Who it is from, as the note request says — nothing about the child.
        body: `${user.name ?? "A teacher"} sent a post for approval.`,
        studentId: input.student_id!,
        data: screenData(SCREEN.mediaApprovals(id)),
        senderUserId: user.id,
      });
    } else if (!isSchoolWide) {
      const parentIds = await recipients.allParentUserIdsForKid(
        input.student_id!,
      );
      await notify({
        receiverUserIds: parentIds,
        title: "New post added.",
        body: null,
        studentId: input.student_id!,
        data: screenData(SCREEN.media(id)),
        senderUserId: user.id,
      });
    }
  } catch (err) {
    console.error("[media] notify failed", err);
  }
  return id;
}

/**
 * Approving is the office's, and only the office's.
 *
 * The legacy web put media approval behind `schoolManagementAccess`, which is
 * roles 1, 2 and 5 — so a teacher could approve their own post and anybody
 * else's. The point of the queue is that somebody other than the person who
 * took the photo decides whether a family sees it; a teacher who can approve
 * makes the queue decorative.
 */
async function requireOffice(
  user: AuthUser,
  action: string,
  kidId: number | null,
): Promise<void> {
  if (!(await mayDecidePost(user, kidId))) {
    throw new ApiError(`Only the school office can ${action}.`, 403);
  }
}

export async function changePostStatus(
  input: ChangePostStatusInput,
  user: AuthUser,
): Promise<boolean> {
  const existing = await repo.findPost(input.id);
  if (!existing) return false;
  const kidId = existing.kid_id != null ? Number(existing.kid_id) : null;
  await requireOffice(user, "approve or reject a post", kidId);
  const now = new Date();
  await repo.updatePost(input.id, {
    status: input.status,
    reason: input.status === 0 ? (input.reason ?? null) : null,
    aproved_by: user.id,
    /*
     * Approving is the moment the post reaches anybody, so that is when it is
     * published. A post approved a week after it was uploaded belongs at the
     * top of the wall today, not buried under the week it waited.
     *
     * Rejecting clears it: the post has reached nobody.
     */
    published_at: input.status === 1 ? (existing.published_at ?? now) : null,
    updated_at: now,
  });
  await logActivity({
    actorId: user.id,
    model: "Post",
    modelId: input.id,
    action: input.status === 1 ? "approved" : "rejected",
  });
  // FCM (legacy MediaController@changeStatus): approve ⇒ the student's parents get "New media
  // approved."; reject ⇒ the uploader gets "New media rejected." with the reason.
  try {
    const kidId = existing.kid_id != null ? Number(existing.kid_id) : null;
    if (input.status === 1 && kidId != null) {
      const parentIds = await recipients.allParentUserIdsForKid(kidId);
      await notify({
        receiverUserIds: parentIds,
        title: "New media approved.",
        body: null,
        studentId: kidId,
        data: screenData(SCREEN.media(input.id)),
        senderUserId: user.id,
      });
    }
    /*
     * The teacher who posted it hears too. Only a rejection used to reach
     * them, so a teacher was left checking the wall to find out whether the
     * office had passed their post.
     */
    if (
      input.status === 1 &&
      existing.upload_by &&
      Number(existing.upload_by) !== user.id
    ) {
      await notify({
        receiverUserIds: [Number(existing.upload_by)],
        title: "Your post was approved",
        body: "It is on the media wall now.",
        studentId: kidId,
        data: screenData(SCREEN.media(input.id)),
        senderUserId: user.id,
      });
    } else if (input.status === 0 && existing.upload_by) {
      await notify({
        receiverUserIds: [Number(existing.upload_by)],
        title: "New media rejected.",
        body: input.reason ?? null,
        studentId: kidId,
        data: screenData(SCREEN.mediaRejected()),
        senderUserId: user.id,
      });
    }
  } catch (err) {
    console.error("[media] notify failed", err);
  }
  return true;
}

/** Approve every pending post for a student (legacy DailyActivity `approveAllMedia`). */
export async function approveAllMediaForKid(
  kidId: number,
  user: AuthUser,
): Promise<void> {
  await requireOffice(user, "approve a post", kidId);
  // Read before approving — afterwards nothing is pending to ask about.
  const uploaders = (await repo.pendingUploadersForKid(kidId)).filter(
    (id) => id !== user.id,
  );
  const { count } = await repo.bulkApproveForKid(kidId, user.id);
  await logActivity({
    actorId: user.id,
    model: "Post",
    modelId: kidId,
    action: "updated",
    changes: {
      fields: [
        {
          field: "status",
          label: `Pending posts (${count})`,
          from: "Pending",
          to: "Approved",
        },
      ],
    },
  });

  /*
   * The family hears about it once, not once per photograph.
   *
   * This button publishes everything that has been waiting on a child, and it
   * said nothing at all: the pictures appeared on the wall and whoever opened
   * the app next found them there, while approving the very same posts one by
   * one told the parents every time. The office pressing one button instead of
   * eight is no reason for a family to be left out.
   *
   * One notification for the batch, because eight buzzes carrying the same
   * sentence is how an app gets muted — and then the message that does matter
   * goes unread too. For the same reason it opens the wall rather than a post:
   * the batch has no single post to open, and the wall is where all of them are.
   *
   * Nothing pending means nothing was published, so there is nothing to say.
   */
  if (count === 0) return;
  try {
    await notify({
      receiverUserIds: await recipients.allParentUserIdsForKid(kidId),
      title: "New media approved.",
      body: null,
      studentId: kidId,
      data: screenData(SCREEN.media()),
      senderUserId: user.id,
    });
    // And whoever posted them, once each, as a single approval does.
    if (uploaders.length > 0) {
      await notify({
        receiverUserIds: uploaders,
        title: "Your posts were approved",
        body: "They are on the media wall now.",
        studentId: kidId,
        data: screenData(SCREEN.media()),
        senderUserId: user.id,
      });
    }
  } catch (err) {
    console.error("[media] notify failed", err);
  }
}

/**
 * Removing a post — the office's, or the poster's own.
 *
 * This asked for nothing but a login: any parent could delete any photo of any
 * child in the school, and the row would come back soft-deleted with their
 * name on it. A family can still remove nothing at all, a teacher only what
 * they posted themselves, and the office anything.
 */
export async function deletePost(id: number, user: AuthUser): Promise<boolean> {
  const existing = await repo.findPost(id);
  if (!existing) return false;
  const isOffice = await mediaOffice(user);
  if (!isOffice && Number(existing.upload_by) !== user.id) {
    throw new ApiError(
      "A post can only be removed by the person who posted it.",
      403,
    );
  }
  await repo.softDeletePost(id, user.id);
  await logActivity({
    actorId: user.id,
    model: "Post",
    modelId: id,
    action: "deleted",
  });
  return true;
}

/**
 * Like or unlike a post, and say what the count is now.
 *
 * The answer carries the truth back rather than leaving the phone to do the
 * arithmetic: a thumb that taps the heart four times fast sends four requests,
 * and only the server knows which of them landed last.
 */
export async function togglePostLike(
  postId: number,
  like: boolean,
  user: AuthUser,
): Promise<{ liked: boolean; like_count: number } | null> {
  /* A heart on a post they cannot see is not a heart they have to press. */
  const post = await readablePost(postId, user);
  if (!post) return null;
  const result = await repo.setPostLike(postId, user.id, like);
  if (like) await tellPoster(post, user, "like");
  return result;
}

/* -------------------------------- comments --------------------------------- */

export async function listComments(
  postId: number,
  user: AuthUser,
): Promise<PostCommentItem[]> {
  /* No post, as far as this reader is concerned, means no conversation under
     it — the names and words below a photograph are part of the photograph. */
  if (!(await readablePost(postId, user))) return [];
  const rows = await repo.listComments(postId);
  const userIds = rows
    .map((r) => r.user_id)
    .filter((n): n is bigint => n != null);
  const [users, liked, likeCounts] = await Promise.all([
    repo.usersByIds(userIds.map((u) => Number(u))),
    repo.likedCommentIds(
      rows.map((r) => Number(r.id)),
      user.id,
    ),
    // The column drifted on old rows — some of them read below zero. The
    // likes themselves never lied.
    repo.commentLikeCountMap(rows.map((r) => Number(r.id))),
  ]);
  return rows.map((r) => {
    const u = r.user_id != null ? users.get(Number(r.user_id)) : undefined;
    return {
      id: Number(r.id),
      parent_id:
        r.comment_parent_id != null ? Number(r.comment_parent_id) : null,
      user_name: u?.name ?? null,
      user_image_url: uploadUrl(u?.image),
      comment: r.comment,
      like_count: likeCounts.get(Number(r.id)) ?? 0,
      is_liked: liked.has(Number(r.id)),
      created_at: r.created_at ? formatDateTime(r.created_at) : null,
    };
  });
}

export async function addComment(
  input: AddCommentInput,
  user: AuthUser,
): Promise<number> {
  /*
   * Only under a post they can read.
   *
   * This took the post id as given, so a comment could be written under any
   * child's photograph in the school — and it would be shown to that child's
   * family with the writer's name on it.
   */
  const post = await readablePost(input.post_id, user);
  if (!post) {
    throw new ApiError(
      "We could not find that post. It may have been removed.",
      404,
    );
  }
  // Portal commenters are staff (no linked kid); the mobile parent/kid app sets kid_id there.
  const now = new Date();
  const id = await repo.createComment({
    user_id: BigInt(user.id),
    post_id: BigInt(input.post_id),
    comment_parent_id:
      input.comment_parent_id != null ? BigInt(input.comment_parent_id) : null,
    comment: input.comment,
    created_at: now,
    updated_at: now,
  });
  await tellPoster(post, user, "comment", input.comment);
  return id;
}

/**
 * Tells the person who posted something that somebody reacted to it.
 *
 * See `post-activity`: the poster and nobody else, never yourself, and a like
 * only once per person per post however often the heart is pressed. A comment
 * carries what was said, the way a chat message does — the poster can read the
 * comments under their own post in any case.
 *
 * It never costs the reaction itself: a heart that failed to notify is still a
 * heart, so a failure here is logged and swallowed.
 */
async function tellPoster(
  post: PostRow,
  user: AuthUser,
  kind: "like" | "comment",
  comment?: string,
): Promise<void> {
  const receiver = postActivityReceiver(
    user.id,
    post.upload_by == null ? null : Number(post.upload_by),
  );
  if (receiver == null) return;
  const postId = Number(post.id);
  try {
    const key = kind === "like" ? postLikeKey(postId, user.id) : null;
    if (key && (await alreadyNotified(receiver, key))) return;

    const who = user.name?.trim() || "Someone";
    await notify({
      receiverUserIds: [receiver],
      title:
        kind === "like"
          ? `${who} liked your post.`
          : `${who} commented on your post.`,
      body: kind === "comment" ? (comment?.trim() ?? null) : null,
      studentId: post.kid_id != null ? Number(post.kid_id) : null,
      data: {
        ...screenData(SCREEN.media(postId)),
        ...(key ? { dedupe: key } : {}),
      },
      senderUserId: user.id,
    });
  } catch (err) {
    console.error("[media] reaction notify failed", err);
  }
}

/**
 * Removing a comment — the office's, or the writer's own.
 *
 * The same line `deletePost` draws, for the same reason: this asked for nothing
 * but a login, so any account could soft-delete any comment on any child's
 * photograph, the replies underneath it with it.
 */
export async function deleteComment(
  id: number,
  user: AuthUser,
): Promise<boolean> {
  const existing = await repo.findComment(id);
  if (!existing) return false;
  const authorId = existing.user_id != null ? Number(existing.user_id) : null;
  if (
    !mayRemoveComment(
      { id: user.id, role: await readerRole(user) },
      { authorId },
    )
  ) {
    throw new ApiError(
      "A comment can only be removed by the person who wrote it.",
      403,
    );
  }
  await repo.deleteComment(id);
  return true;
}

/**
 * Like or unlike a comment, and say what the count is now.
 *
 * `like` left out toggles — but the toggle is decided inside the write, not
 * from a state the phone read a moment ago, so a thumb tapping four times fast
 * cannot leave two likes from one person behind it.
 */
export async function toggleCommentLike(
  commentId: number,
  user: AuthUser,
  like?: boolean,
): Promise<{ liked: boolean; like_count: number } | null> {
  const comment = await repo.findComment(commentId);
  if (!comment) return null;
  /* The post carries the audience, so a comment under one nobody showed them
     is not theirs to like either. */
  const postId = comment.post_id != null ? Number(comment.post_id) : 0;
  if (!(await readablePost(postId, user))) return null;
  return repo.setCommentLike(commentId, postId, user.id, like);
}
