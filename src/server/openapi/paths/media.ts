/**
 * Media / Posts endpoints (`/api/media/*`). Student photo galleries, the approval queue,
 * post creation (upload media → create post referencing the uploaded ids), comments and
 * comment likes. Ports the legacy `MediaController` (CLAUDE.md §6).
 *
 * Every operation resolves the caller from the **Bearer access token** (`getBearerUser`);
 * an unauthenticated request receives `401`. School-admin/admin posts are auto-approved
 * (status 1); teacher posts start Pending (null) and teachers are scoped to their room
 * students / own uploads.
 */
import {
  BEARER,
  ERR,
  formBody,
  jsonBody,
  ok,
  pageResultSchema,
  paginationBody,
  pathParam,
} from "../kit";
import type { PathsObject } from "../types";

const TAG = "Media";

/** One media file attached to a post (`PostMediaFile`). */
const postMediaFileSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 501 },
    name: {
      type: "string",
      nullable: true,
      example: "storage/images/media/abc123.jpg",
    },
    url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/images/media/abc123.jpg",
    },
  },
} as const;

/** One row in the paginated approval-queue list (`PostListItem`). */
const postListItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 88 },
    kid_id: { type: "integer", nullable: true, example: 128 },
    student_name: { type: "string", nullable: true, example: "Sam Student" },
    student_image_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/images/kids/128.jpg",
    },
    uploaded_by: { type: "string", nullable: true, example: "Jane Teacher" },
    description: {
      type: "string",
      nullable: true,
      example: "Art class this morning.",
    },
    status: {
      type: "integer",
      nullable: true,
      description: "1 Approved · 0 Rejected · null Pending.",
      example: null,
    },
    status_label: { type: "string", example: "Pending" },
    reason: { type: "string", nullable: true, example: null },
    media_count: { type: "integer", example: 3 },
    like_count: { type: "integer", example: 5 },
    created_at: {
      type: "string",
      nullable: true,
      example: "2024-05-10 09:30 AM",
    },
  },
} as const;

/** A student's gallery post — a `PostListItem` plus its media + comment count (`PostDetail`). */
const postDetailSchema = {
  type: "object",
  properties: {
    ...postListItemSchema.properties,
    medias: { type: "array", items: postMediaFileSchema },
    comment_count: { type: "integer", example: 2 },
  },
} as const;

/** One comment on a post (`PostCommentItem`). */
const postCommentItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 301 },
    parent_id: { type: "integer", nullable: true, example: null },
    user_name: { type: "string", nullable: true, example: "Jane Teacher" },
    user_image_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/images/users/42.jpg",
    },
    comment: {
      type: "string",
      nullable: true,
      example: "So proud of the class today!",
    },
    like_count: { type: "integer", example: 1 },
    is_liked: { type: "boolean", example: false },
    created_at: {
      type: "string",
      nullable: true,
      example: "2024-05-10 10:15 AM",
    },
  },
} as const;

const postIdParam = pathParam("postId", "Post id.", { type: "integer" }, 88);
const commentIdParam = pathParam("id", "Comment id.", { type: "integer" }, 301);

/**
 * Request body for the posts / approval-queue list (`postListQuerySchema`) — the shared
 * pagination params plus the approval `status` tab. All fields optional.
 */
const listBodySchema = {
  type: "object",
  properties: {
    ...(paginationBody.properties ?? {}),
    status: {
      type: "string",
      enum: ["all", "pending", "approved", "rejected"],
      default: "all",
      description: "Approval status tab.",
      example: "pending",
    },
  },
} as const;

const listBodyExample = {
  page: 1,
  pageSize: 20,
  search: "art",
  status: "pending",
};

export const mediaPaths: PathsObject = {
  "/api/media/get-student-media/{id}": {
    get: {
      tags: [TAG],
      summary: "Get a student's media gallery",
      description:
        "Return every gallery post for one student, each with its attached media files and " +
        "comment count (mirrors legacy `getStudentMedia`). **Requires a Bearer token** for " +
        "somebody who may read that child — their own family, a teacher of one of their " +
        "rooms, or the office; anybody else receives `403`. A family sees the approved posts " +
        "of their own child, a teacher those of their rooms plus their own unapproved ones, " +
        "and the office everything.",
      security: BEARER,
      parameters: [
        pathParam("id", "Student (kid) id.", { type: "integer" }, 128),
      ],
      responses: {
        "200": ok(
          "The student's posts.",
          { type: "array", items: postDetailSchema },
          {
            example: {
              data: [
                {
                  id: 88,
                  kid_id: 128,
                  student_name: "Sam Student",
                  student_image_url: "/api/uploads/images/kids/128.jpg",
                  uploaded_by: "Jane Teacher",
                  description: "Art class this morning.",
                  status: 1,
                  status_label: "Approved",
                  reason: null,
                  media_count: 3,
                  like_count: 5,
                  created_at: "2024-05-10 09:30 AM",
                  medias: [
                    {
                      id: 501,
                      name: "storage/images/media/abc123.jpg",
                      url: "/api/uploads/images/media/abc123.jpg",
                    },
                  ],
                  comment_count: 2,
                },
              ],
              message: "OK",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/media/pending-approval": {
    post: {
      tags: [TAG],
      summary: "List posts / approval queue",
      description:
        "Return a server-paginated list of posts filtered by approval `status` tab (mirrors " +
        "legacy `pendingApproval`). Pagination, debounced search and the `status` tab are " +
        "supplied in the JSON request body (all optional). The office sees every post; a teacher " +
        "sees their own uploads; a family receives an empty page — this is the school's " +
        "approval queue, not a feed. **Requires a Bearer token**; an unauthenticated request " +
        "receives `401`.",
      security: BEARER,
      requestBody: jsonBody(listBodySchema, {
        required: false,
        description:
          "Pagination plus the approval `status` tab (all optional).",
        example: listBodyExample,
      }),
      responses: {
        "200": ok(
          "Paginated post list.",
          pageResultSchema(postListItemSchema),
          {
            example: {
              data: {
                items: [
                  {
                    id: 88,
                    kid_id: 128,
                    student_name: "Sam Student",
                    student_image_url: "/api/uploads/images/kids/128.jpg",
                    uploaded_by: "Jane Teacher",
                    description: "Art class this morning.",
                    status: null,
                    status_label: "Pending",
                    reason: null,
                    media_count: 3,
                    like_count: 5,
                    created_at: "2024-05-10 09:30 AM",
                  },
                ],
                page: 1,
                pageSize: 20,
                total: 12,
                totalPages: 1,
              },
              message: "OK",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/media/post-media-store": {
    post: {
      tags: [TAG],
      summary: "Upload a post media file",
      description:
        "Upload one media file for a student (mirrors legacy `postMediaStore`). The file is " +
        "stored unattached and its id is returned; pass those ids to `POST /api/media/store-post` " +
        "to create the post. Body is **`multipart/form-data`**. **Requires a Bearer token**; an " +
        "unauthenticated request receives `401`.",
      security: BEARER,
      requestBody: formBody({
        type: "object",
        required: ["student_id", "file"],
        properties: {
          student_id: {
            type: "integer",
            description: "Student (kid) id the media belongs to.",
            example: 128,
          },
          file: {
            type: "string",
            format: "binary",
            description: "The image/video file to upload.",
          },
        },
      }),
      responses: {
        "200": ok(
          "Media uploaded — returns the new media id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 501 } },
          },
          {
            message: "Media uploaded successfully.",
            example: {
              data: { id: 501 },
              message: "Media uploaded successfully.",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/media/store-post": {
    post: {
      tags: [TAG],
      summary: "Create a post",
      description:
        "Create a post that references already-uploaded media ids (mirrors legacy `storePost`). " +
        "School-admin/admin posts are auto-approved (status 1); teacher posts start Pending " +
        "(null) and notify the school-admins. The school posts, not the families: a teacher " +
        "may post about a child in their own rooms and the office about anyone, while any " +
        "other account receives `403`. **Requires a Bearer token**; an unauthenticated " +
        "request receives `401`.",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["student_id", "ids"],
          properties: {
            student_id: {
              type: "integer",
              description: "Student (kid) id.",
              example: 128,
            },
            description: {
              type: "string",
              nullable: true,
              description: "Optional caption.",
              example: "Art class this morning.",
            },
            ids: {
              type: "array",
              items: { type: "integer" },
              minItems: 1,
              description:
                "Ids returned by `POST /api/media/post-media-store` (at least one).",
              example: [501, 502],
            },
          },
        },
        {
          example: {
            student_id: 128,
            description: "Art class this morning.",
            ids: [501, 502],
          },
        },
      ),
      responses: {
        "200": ok(
          "Post created — returns the new post id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 88 } },
          },
          {
            message: "Post created successfully.",
            example: {
              data: { id: 88 },
              message: "Post created successfully.",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/media/add-comment": {
    post: {
      tags: [TAG],
      summary: "Add a comment",
      description:
        "Add a comment (or reply) to a post (mirrors legacy `addComment`). Pass " +
        "`comment_parent_id` to reply to another comment. **Requires a Bearer token**; an " +
        "unauthenticated request receives `401`.",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["post_id", "comment"],
          properties: {
            post_id: { type: "integer", example: 88 },
            comment: {
              type: "string",
              minLength: 1,
              example: "So proud of the class today!",
            },
            comment_parent_id: {
              type: "integer",
              nullable: true,
              description: "Parent comment id when replying.",
              example: null,
            },
          },
        },
        { example: { post_id: 88, comment: "So proud of the class today!" } },
      ),
      responses: {
        "200": ok(
          "Comment added — returns the new comment id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 301 } },
          },
          {
            message: "Comment added successfully.",
            example: {
              data: { id: 301 },
              message: "Comment added successfully.",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/media/comment-list/{postId}": {
    get: {
      tags: [TAG],
      summary: "List post comments",
      description:
        "Return all comments for a post, each flagged with whether the caller has liked it " +
        "(mirrors legacy `commentList`). **Requires a Bearer token**; an unauthenticated request " +
        "receives `401`.",
      security: BEARER,
      parameters: [postIdParam],
      responses: {
        "200": ok(
          "The post's comments.",
          { type: "array", items: postCommentItemSchema },
          {
            example: {
              data: [
                {
                  id: 301,
                  parent_id: null,
                  user_name: "Jane Teacher",
                  user_image_url: "/api/uploads/images/users/42.jpg",
                  comment: "So proud of the class today!",
                  like_count: 1,
                  is_liked: false,
                  created_at: "2024-05-10 10:15 AM",
                },
              ],
              message: "OK",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/media/comment-like/{id}": {
    get: {
      tags: [TAG],
      summary: "Toggle a comment like",
      description:
        "Toggle the caller's like on a comment — likes if not yet liked, otherwise removes the " +
        "like (mirrors legacy `postCommentLike`). **Requires a Bearer token**; an unauthenticated " +
        "request receives `401`. Returns `404` when the comment does not exist.",
      security: BEARER,
      parameters: [commentIdParam],
      responses: {
        "200": ok(
          "Comment like toggled.",
          { type: "object", nullable: true, example: null },
          {
            message: "Comment like updated successfully.",
            example: {
              data: null,
              message: "Comment like updated successfully.",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "404": ERR.notFound,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/media/delete-comment/{id}": {
    delete: {
      tags: [TAG],
      summary: "Delete a comment",
      description:
        "Delete a comment and its replies (mirrors legacy `deleteComment`). A comment is removed " +
        "by the person who wrote it or by the office — anybody else receives `403`. " +
        "**Requires a Bearer token**; an unauthenticated request receives `401`. Returns " +
        "`404` when the comment does not exist.",
      security: BEARER,
      parameters: [commentIdParam],
      responses: {
        "200": ok(
          "Comment deleted.",
          { type: "object", nullable: true, example: null },
          {
            message: "Comment deleted successfully.",
            example: {
              data: null,
              message: "Comment deleted successfully.",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "404": ERR.notFound,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/media/delete-post/{id}": {
    delete: {
      tags: [TAG],
      summary: "Delete a post",
      description:
        "Soft-delete a post along with its media and comments (mirrors legacy `deletePost`; " +
        "writes an activity-log entry). **Requires a Bearer token**; an unauthenticated request " +
        "receives `401`. Returns `404` when the post does not exist.",
      security: BEARER,
      parameters: [pathParam("id", "Post id.", { type: "integer" }, 88)],
      responses: {
        "200": ok(
          "Post deleted.",
          { type: "object", nullable: true, example: null },
          {
            message: "Post deleted successfully.",
            example: {
              data: null,
              message: "Post deleted successfully.",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "404": ERR.notFound,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },
};
