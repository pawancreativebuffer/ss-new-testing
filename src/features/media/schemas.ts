/**
 * Zod schemas for the Media/Posts feature — shared by the web actions and `/api/media` route
 * handlers. Ports the legacy `MediaController` validation (CLAUDE.md §6).
 */
import { z } from "zod";

import { calendarDateSchema, paginationSchema } from "@/lib/validations";

/**
 * Upload one media file (legacy `postMediaStore`; the file is a FormData part).
 *
 * `student_id` is optional for the same reason it is optional on the post: a
 * school-wide post is about no child, so there is none to name here either. It
 * only decides which family the media row is stamped with.
 */
export const uploadMediaSchema = z.object({
  student_id: z.coerce.number().int().positive().optional(),
});
export type UploadMediaInput = z.infer<typeof uploadMediaSchema>;

/** Create a post from already-uploaded media ids (legacy `storePost`). */
export const createPostSchema = z.object({
  /**
   * The child the post is about. Left out, the post is the whole school's.
   *
   * That absence is the visibility model: a post with no child is school-wide,
   * a post with one belongs to that child's family, their room's teachers and
   * the office. Only the office may leave it out — the service enforces that,
   * because a teacher's school-wide post would reach every family unread.
   */
  student_id: z.coerce.number().int().positive().optional(),
  description: z.string().trim().optional().nullable(),
  ids: z
    .array(z.coerce.number().int().positive())
    .min(1, "Add at least one file."),
});
export type CreatePostInput = z.infer<typeof createPostSchema>;

/** Approval queue list — status tab + search (legacy `pendingApproval`). */
export const postListQuerySchema = paginationSchema.extend({
  status: z.enum(["all", "pending", "approved", "rejected"]).default("all"),
});
export type PostListQuery = z.infer<typeof postListQuerySchema>;

/**
 * The wall.
 *
 * One endpoint, one `tab`, and the server decides what that tab means for the
 * person asking — a parent's "all" is the school's posts plus their own
 * children's, a teacher's is the school's plus the rooms they teach. The client
 * cannot widen it by asking differently.
 */
export const feedQuerySchema = paginationSchema.extend({
  tab: z
    .enum(["all", "private", "public", "pending", "rejected"])
    .default("all"),
  /** Admin filters. Ignored for the roles that may not use them. */
  kid_id: z.coerce.number().int().positive().optional(),
  room_id: z.coerce.number().int().positive().optional(),
  uploader_id: z.coerce.number().int().positive().optional(),
  /* Dates, checked here rather than left to the database: an unparseable one
     went into the query as an Invalid Date and came back as a 500. */
  from: calendarDateSchema.optional(),
  to: calendarDateSchema.optional(),
  search: z.string().trim().optional(),
});
export type FeedQuery = z.infer<typeof feedQuerySchema>;

/**
 * Posts somebody has just looked at.
 *
 * Sent in batches as the wall scrolls, never one request per post: a thumb
 * moves past twenty photos in a few seconds and twenty requests for that is a
 * waste of the school's bandwidth and ours.
 */
export const recordViewsSchema = z.object({
  post_ids: z
    .array(z.coerce.number().int().positive())
    .min(1)
    .max(60, "That is too many posts at once. Choose 60 or fewer."),
});
export type RecordViewsInput = z.infer<typeof recordViewsSchema>;

/** The office's numbers for a stretch of time. */
export const insightsQuerySchema = z.object({
  /* Dates, checked here rather than left to the database: an unparseable one
     went into the query as an Invalid Date and came back as a 500. */
  from: calendarDateSchema.optional(),
  to: calendarDateSchema.optional(),
  room_id: z.coerce.number().int().positive().optional(),
});
export type InsightsQuery = z.infer<typeof insightsQuerySchema>;

/** Approve (1) / reject (0 + reason) a post (legacy DailyActivity `approveRecjectMedia`). */
export const changePostStatusSchema = z
  .object({
    id: z.coerce.number().int().positive(),
    status: z.coerce
      .number()
      .int()
      .refine((v) => v === 0 || v === 1, {
        message: "Choose approve or reject.",
      }),
    reason: z.string().trim().optional().nullable(),
  })
  .superRefine((val, ctx) => {
    if (val.status === 0 && !val.reason?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reason"],
        message: "A reason is required.",
      });
    }
  });
export type ChangePostStatusInput = z.infer<typeof changePostStatusSchema>;

export const addCommentSchema = z.object({
  post_id: z.coerce.number().int().positive(),
  comment: z.string().trim().min(1, "Comment is required"),
  comment_parent_id: z.coerce.number().int().positive().optional().nullable(),
});
export type AddCommentInput = z.infer<typeof addCommentSchema>;
