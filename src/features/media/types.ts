/**
 * Media/Posts feature DTOs — JSON-safe. Mirror the legacy `posts` + `post_medias` +
 * `post_comments` + likes (CLAUDE.md §6). Post `status`: 1 = Approved, 0 = Rejected,
 * null = Pending. School-admin/admin posts are auto-approved.
 */

export function postStatusLabel(status: number | null): string {
  if (status === 1) return "Approved";
  if (status === 0) return "Rejected";
  return "Pending";
}

export interface StudentMediaItem {
  kid_id: number;
  name: string | null;
  image_url: string | null;
  post_count: number;
}

export interface PostMediaFile {
  id: number;
  name: string | null;
  url: string | null;
}

export interface PostListItem {
  id: number;
  kid_id: number | null;
  student_name: string | null;
  student_image_url: string | null;
  uploaded_by: string | null;
  description: string | null;
  status: number | null;
  status_label: string;
  reason: string | null;
  media_count: number;
  like_count: number;
  created_at: string | null;
}

export interface PostCommentItem {
  id: number;
  parent_id: number | null;
  user_name: string | null;
  user_image_url: string | null;
  comment: string | null;
  like_count: number;
  is_liked: boolean;
  created_at: string | null;
}

export interface PostDetail extends PostListItem {
  medias: PostMediaFile[];
  comment_count: number;
}

/** One post on the wall, with everything the card draws. */
export interface FeedPost extends PostDetail {
  /** "public" when the post is the school's, "private" when it is a child's. */
  visibility: "public" | "private";
  /** One line, in plain English, saying who can see it. */
  visibility_note: string;
  uploader_image_url: string | null;
  /** Has the person reading it liked it? */
  liked: boolean;
  published_at: string | null;
}

/** The office's numbers for a stretch of time. */
export interface MediaInsights {
  from: string;
  to: string;
  posts: number;
  impressions: number;
  /** How many different people saw anything at all. */
  reach: number;
  likes: number;
  comments: number;
  pending: number;
  /** Impressions and engagement, room by room and child by child. */
  by_room: InsightRow[];
  by_student: InsightRow[];
  by_uploader: InsightRow[];
  top_posts: FeedPost[];
}

export interface InsightRow {
  id: number | null;
  label: string;
  posts: number;
  impressions: number;
  likes: number;
  comments: number;
}
