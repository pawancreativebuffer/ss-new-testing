"use server";

/**
 * Server actions for the Media/Posts feature (web UI). Authenticates via the session cookie and
 * enforces the school-portal roles, then delegates to the media service. Mirrors the legacy
 * `schoolManagement\MediaController` (CLAUDE.md §6). Media upload posts `FormData`.
 */
import { revalidatePath } from "next/cache";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { fileOrKey } from "@/server/http";
import { kidScopeFor } from "@/server/rbac/access";
import { officeUser, staffUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import { kidOptions } from "@/server/repositories/posts.repository";
import type { AccessLevel } from "@/features/roles/modules";
import { roomFilterOptions } from "@/features/rooms/services/rooms.service";
import type { AuthUser } from "@/types";

import {
  addCommentSchema,
  changePostStatusSchema,
  createPostSchema,
  feedQuerySchema,
  insightsQuerySchema,
  postListQuerySchema,
  recordViewsSchema,
  uploadMediaSchema,
} from "./schemas";
import {
  addComment,
  changePostStatus,
  createPost,
  deleteComment,
  deletePost,
  filterStudentOptions,
  getPost,
  getStudentPosts,
  listComments,
  listFeed,
  listPosts,
  listStudentsWithMedia,
  listUploaders,
  mediaInsights,
  recordViews,
  toggleCommentLike,
  togglePostLike,
  uploadMedia,
} from "./services/media.service";
import type {
  FeedPost,
  MediaInsights,
  PostCommentItem,
  PostDetail,
  PostListItem,
  StudentMediaItem,
} from "./types";

type ActionResult =
  | { ok: true; id?: number }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

const emptyPage = { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };

/** Staff — or a written role with `needed` on Media (Read to look). */
async function requireSchoolUser(
  needed: AccessLevel = "read",
): Promise<AuthUser | null> {
  return staffUser("media", needed);
}

function fieldErrorsFrom(
  fieldErrors: Record<string, string[]>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(fieldErrors)) if (v[0]) out[k] = v[0];
  return out;
}

/** The children a new post can be about — active ones only. */
export async function mediaStudentOptionsAction(): Promise<
  { value: string; label: string }[]
> {
  const user = await requireSchoolUser("write");
  if (!user) return [];
  const options = await kidOptions();
  /* A written role posts about the children its role reaches. */
  if (user.role === ROLE.CUSTOM) {
    const reach = await kidScopeFor(user, "media");
    if (reach !== undefined) {
      return options.filter((o) => reach.includes(Number(o.value)));
    }
  }
  return options;
}

/**
 * The children the wall can be narrowed to — a child who has left included.
 *
 * Their photographs are still on the wall, so the filter has to be able to
 * reach them. Scoped to the asker, which is why the user goes through to the
 * service rather than being checked and dropped here.
 */
export async function mediaFilterStudentOptionsAction(): Promise<
  { value: string; label: string }[]
> {
  const user = await requireSchoolUser();
  if (!user) return [];
  return filterStudentOptions(user);
}

/**
 * The office — the only role that decides a post. A written role with Admin
 * on Media is let in; whether the post's child is within its reach is the
 * service's question.
 */
async function requireOfficeUser(): Promise<AuthUser | null> {
  return officeUser("media", "admin");
}

/**
 * The office's school-wide views — insights, uploaders, rooms. A written role
 * needs Admin on Media and to reach every student.
 */
async function requireWholeSchoolOffice(): Promise<AuthUser | null> {
  const user = await requireOfficeUser();
  if (!user) return null;
  if (user.role === ROLE.CUSTOM) {
    return (await kidScopeFor(user, "media")) === undefined ? user : null;
  }
  return user;
}

/**
 * The wall — one page of it, for whoever is asking.
 *
 * The `tab` says what kind of thing to show; how far it reaches is the
 * service's decision, never the caller's.
 */
export async function listFeedAction(
  input: unknown,
): Promise<PageResult<FeedPost>> {
  const user = await requireSchoolUser();
  if (!user) return emptyPage;
  const query = feedQuerySchema.parse(input ?? {});
  return listFeed(query, user);
}

/**
 * Posts that have just been on screen.
 *
 * Sent in batches as the wall scrolls. Ids the reader may not see are dropped
 * by the service, so nobody can inflate a post's reach.
 */
export async function recordViewsAction(input: unknown): Promise<number> {
  const user = await requireSchoolUser();
  if (!user) return 0;
  const parsed = recordViewsSchema.safeParse(input);
  if (!parsed.success) return 0;
  return recordViews(parsed.data, user);
}

/** What the school got back for what it posted. The office's alone. */
export async function mediaInsightsAction(
  input: unknown,
): Promise<MediaInsights | null> {
  const user = await requireWholeSchoolOffice();
  if (!user) return null;
  const query = insightsQuerySchema.parse(input ?? {});
  return mediaInsights(query);
}

/** The rooms the office can narrow the wall to. */
export async function mediaRoomOptionsAction(): Promise<
  { value: string; label: string }[]
> {
  const user = await requireWholeSchoolOffice();
  if (!user) return [];
  return roomFilterOptions();
}

/** Who has posted — the office's uploader filter. */
export async function mediaUploadersAction(): Promise<
  { id: number; name: string; image_url: string | null }[]
> {
  const user = await requireWholeSchoolOffice();
  if (!user) return [];
  return listUploaders();
}

export async function listStudentsMediaAction(
  input: unknown,
): Promise<PageResult<StudentMediaItem>> {
  const user = await requireSchoolUser();
  if (!user) return emptyPage;
  const query = postListQuerySchema.parse(input ?? {});
  return listStudentsWithMedia(query, user);
}

export async function listPostsAction(
  input: unknown,
): Promise<PageResult<PostListItem>> {
  const user = await requireSchoolUser();
  if (!user) return emptyPage;
  const query = postListQuerySchema.parse(input ?? {});
  return listPosts(query, user);
}

export async function getStudentPostsAction(
  kidId: number,
): Promise<PostDetail[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  return getStudentPosts(kidId, user);
}

export async function getPostAction(id: number): Promise<PostDetail | null> {
  const user = await requireSchoolUser();
  if (!user) return null;
  return getPost(id, user);
}

export async function uploadMediaAction(
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  /*
   * No student is a school-wide post, and the form says so by leaving the
   * field out — which `FormData` answers with `null`. `z.coerce.number()` turns
   * that `null` into 0, `.positive()` refuses it, and `.optional()` only ever
   * forgave `undefined`. So every upload for a post to the whole school failed
   * here with "Choose a student.", and the composer, which only counts what
   * came back, reported it as "That upload did not finish". The office is the
   * only one who posts to everyone, so it was the office that could not.
   */
  const parsed = uploadMediaSchema.safeParse({
    student_id: formData.get("student_id") || undefined,
  });
  if (!parsed.success) return { ok: false, error: "Choose a student." };
  // Bytes, or a key for a file the browser already put on S3.
  const file = await fileOrKey(formData, "file");
  if (!file) {
    return { ok: false, error: "Choose a file to upload." };
  }
  const id = await uploadMedia(parsed.data.student_id, file, user);
  return { ok: true, id };
}

export async function createPostAction(input: unknown): Promise<ActionResult> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const parsed = createPostSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      ),
    };
  }
  const id = await createPost(parsed.data, user);
  revalidatePath(ROUTES.schoolAdmin.media);
  return { ok: true, id };
}

export async function changePostStatusAction(
  input: unknown,
): Promise<ActionResult> {
  /* The service refuses a teacher too, by throwing; asking here turns that into
     the sentence the dialog can actually show. */
  const user = await requireOfficeUser();
  if (!user) {
    return {
      ok: false,
      error: "Only the office can approve or reject a post.",
    };
  }
  const parsed = changePostStatusSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      ),
    };
  }
  const ok = await changePostStatus(parsed.data, user);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that post. It may have been removed.",
    };
  return { ok: true };
}

export async function deletePostAction(id: number): Promise<ActionResult> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const ok = await deletePost(id, user);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that post. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.media);
  return { ok: true };
}

export async function togglePostLikeAction(
  id: number,
  like: boolean,
): Promise<ActionResult> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const ok = await togglePostLike(id, like, user);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that post. It may have been removed.",
    };
  return { ok: true };
}

export async function listCommentsAction(
  postId: number,
): Promise<PostCommentItem[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  return listComments(postId, user);
}

export async function addCommentAction(input: unknown): Promise<ActionResult> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const parsed = addCommentSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Write a comment first." };
  const id = await addComment(parsed.data, user);
  return { ok: true, id };
}

export async function deleteCommentAction(id: number): Promise<ActionResult> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const ok = await deleteComment(id, user);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that comment. It may have been removed.",
    };
  return { ok: true };
}

export async function toggleCommentLikeAction(
  id: number,
): Promise<ActionResult> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const ok = await toggleCommentLike(id, user);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that comment. It may have been removed.",
    };
  return { ok: true };
}
