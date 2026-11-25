/**
 * Notes endpoints (`/api/note/*`). Teacher↔parent notes about a student with a
 * school-admin approve/reject workflow and likes (legacy `NoteController`, CLAUDE.md §6).
 *
 * Every operation resolves the caller with `getBearerUser` — a valid **Bearer token** is
 * required (any authenticated account). The list is role-scoped by the service: teachers
 * see notes for kids in their rooms; parents/kids see only *approved* notes for their own
 * children; admins/school-admins are unscoped. School-admin-created notes are auto-approved
 * (status 1); everyone else's start Pending (null) and await approve (1) / reject (2 + reason).
 */
import {
  BEARER,
  ERR,
  jsonBody,
  ok,
  pageResultSchema,
  paginationBody,
  pathParam,
} from "../kit";
import type { PathsObject } from "../types";

const TAG = "Notes";

/** One row in the paginated notes list (`NoteListItem`). */
const noteListItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 214 },
    title: {
      type: "string",
      nullable: true,
      description:
        "Derived from the first sentence of the description (legacy `strtok`).",
      example: "Great progress with self-feeding today",
    },
    description: {
      type: "string",
      nullable: true,
      example:
        "Great progress with self-feeding today. Ethan used his spoon independently for most of lunch.",
    },
    student_name: {
      type: "string",
      nullable: true,
      description:
        "The kid's `guardian_name` (legacy `note_attendee_user_name`).",
      example: "Ethan Brooks",
    },
    student_user_id: {
      type: "integer",
      nullable: true,
      description:
        "The student's linked user id (`note_attendee_user_id` = kids.user_id).",
      example: 903,
    },
    student_image_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/images/kids/128.jpg",
    },
    created_by_name: {
      type: "string",
      nullable: true,
      example: "Jane Teacher",
    },
    created_by_image_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/images/users/42.jpg",
    },
    file_url: {
      type: "string",
      nullable: true,
      description: "Attachment URL (web-only upload; null via the JSON API).",
      example: null,
    },
    note_date: { type: "string", nullable: true, example: "2024-05-10" },
    note_time: {
      type: "string",
      nullable: true,
      description: "Formatted time of day (`h:mm A`).",
      example: "12:30 PM",
    },
    status: {
      type: "integer",
      nullable: true,
      description: "null Pending · 1 Approved · 2 Rejected.",
      example: 1,
    },
    status_label: {
      type: "string",
      description: "Human label: Pending · Approved · Rejected.",
      example: "Approved",
    },
    reject_reason: { type: "string", nullable: true, example: null },
    like_count: { type: "integer", example: 3 },
    is_liked: {
      type: "boolean",
      description: "Whether the current user has liked this note.",
      example: true,
    },
  },
} as const;

/** Full note detail (`NoteDetail`) — list item plus timestamps. */
const noteDetailSchema = {
  type: "object",
  properties: {
    ...noteListItemSchema.properties,
    created_at: {
      type: "string",
      format: "date-time",
      nullable: true,
      example: "2024-05-10T12:30:00.000Z",
    },
    updated_at: {
      type: "string",
      format: "date-time",
      nullable: true,
      example: "2024-05-10T14:05:00.000Z",
    },
  },
} as const;

const noteListItemExample = {
  id: 214,
  title: "Great progress with self-feeding today",
  description:
    "Great progress with self-feeding today. Ethan used his spoon independently for most of lunch.",
  student_name: "Ethan Brooks",
  student_user_id: 903,
  student_image_url: "/api/uploads/images/kids/128.jpg",
  created_by_name: "Jane Teacher",
  created_by_image_url: "/api/uploads/images/users/42.jpg",
  file_url: null,
  note_date: "2024-05-10",
  note_time: "12:30 PM",
  status: 1,
  status_label: "Approved",
  reject_reason: null,
  like_count: 3,
  is_liked: true,
};

/**
 * Request body for the notes list (`noteListQuerySchema`) — the shared pagination params
 * plus the optional `student_id` filter. All fields optional.
 */
const listBodySchema = {
  type: "object",
  properties: {
    ...(paginationBody.properties ?? {}),
    student_id: {
      type: "integer",
      description:
        "Filter by the student's linked user id (`note_attendee_user_id`).",
      example: 903,
    },
    start_date: {
      type: "string",
      format: "date",
      description: "Notes dated on or after this day (`note_date`).",
      example: "2026-05-01",
    },
    end_date: {
      type: "string",
      format: "date",
      description: "Notes dated on or before this day.",
      example: "2026-05-31",
    },
    teacher_id: {
      type: "integer",
      description:
        "Written by this member of staff — a `teachers.id`, resolved to the " +
        "account that wrote the note.",
      example: 85,
    },
    status: {
      type: "integer",
      enum: [0, 1, 2],
      description:
        "Where the note stands — `0` pending (stored as `NULL`), `1` approved, " +
        "`2` rejected. Ignored for a Parent / Kid, who are only ever shown " +
        "approved notes.",
      example: 0,
    },
    written_by: {
      type: "string",
      enum: ["me", "office"],
      description:
        "Written by the caller (`me`) or by Admin / School-Admin (`office`) — " +
        "the same question for a caller with no staff list to pick from. Takes " +
        "precedence over `teacher_id`.",
      example: "me",
    },
  },
} as const;

const listBodyExample = {
  page: 1,
  pageSize: 20,
  search: "feeding",
  student_id: 903,
};

const noteIdParam = pathParam("id", "Note id.", { type: "integer" }, 214);

export const notesPaths: PathsObject = {
  "/api/note/list": {
    post: {
      tags: [TAG],
      summary: "List notes",
      description:
        "Return a server-paginated, **role-scoped** list of notes (legacy `getNoteList`). " +
        "Teachers see notes for kids in their rooms; parents/kids see only *approved* notes " +
        "for their own children; admins/school-admins see all. Pagination, debounced search, " +
        "the optional `student_id` / `start_date` / `end_date` / `teacher_id` filters and " +
        "allow-listed sorting are supplied in the JSON " +
        "request body (all optional). **Requires a Bearer token** (any authenticated account).",
      security: BEARER,
      requestBody: jsonBody(listBodySchema, {
        required: false,
        description:
          "Pagination plus the optional `student_id`, date range and `teacher_id` filters.",
        example: listBodyExample,
      }),
      responses: {
        "200": ok(
          "Paginated notes list.",
          pageResultSchema(noteListItemSchema),
          {
            example: {
              data: {
                items: [noteListItemExample],
                page: 1,
                pageSize: 20,
                total: 42,
                totalPages: 3,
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

  "/api/note/show/{id}": {
    get: {
      tags: [TAG],
      summary: "Get note detail",
      description:
        "Return one note with sender/receiver details, like data, and timestamps " +
        "(legacy `noteDetail`). **Requires a Bearer token**, and the note has to be one the " +
        "caller may read: a family reads approved notes about their own children, a teacher " +
        "those of their rooms, the office all of them. Anything else answers `404`, which is " +
        "also what a note that does not exist answers.",
      security: BEARER,
      parameters: [noteIdParam],
      responses: {
        "200": ok("The note.", noteDetailSchema, {
          example: {
            data: {
              ...noteListItemExample,
              created_at: "2024-05-10T12:30:00.000Z",
              updated_at: "2024-05-10T14:05:00.000Z",
            },
            message: "OK",
            status: 200,
          },
        }),
        "401": ERR.unauthorized,
        "422": ERR.validation,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },

  "/api/note/store": {
    post: {
      tags: [TAG],
      summary: "Create note",
      description:
        "Create a note about a student (legacy `store`). The `title` is derived server-side " +
        "from the first sentence of `description`. School-admin notes are **auto-approved** " +
        "(status 1); everyone else's start **Pending** (null) and await approval. Attachment " +
        "upload is web-only — the JSON API stores the text fields only. **Requires a Bearer " +
        "token** (any authenticated account).",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["note_attendee_user_id"],
          properties: {
            note_attendee_user_id: {
              type: "integer",
              description: "The student's linked user id (`kids.user_id`).",
              example: 903,
            },
            description: {
              type: "string",
              nullable: true,
              example:
                "Great progress with self-feeding today. Ethan used his spoon independently for most of lunch.",
            },
            note_date: {
              type: "string",
              nullable: true,
              description: "Date (YYYY-MM-DD).",
              example: "2024-05-10",
            },
            note_time: {
              type: "string",
              nullable: true,
              description: "Time of day (e.g. `12:30 PM`).",
              example: "12:30 PM",
            },
          },
        },
        {
          example: {
            note_attendee_user_id: 903,
            description:
              "Great progress with self-feeding today. Ethan used his spoon independently for most of lunch.",
            note_date: "2024-05-10",
            note_time: "12:30 PM",
          },
        },
      ),
      responses: {
        "200": ok(
          "Note created — returns the new note id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 214 } },
          },
          {
            message: "Note added successfully.",
            example: {
              data: { id: 214 },
              message: "Note added successfully.",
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

  "/api/note/update": {
    post: {
      tags: [TAG],
      summary: "Update note",
      description:
        "Edit a note (legacy `updateNote`). `id` and `note_attendee_user_id` are required; " +
        "other fields fall back to the existing values. If `title` is blank it is re-derived " +
        "from `description`. Attachment upload is web-only. **Requires a Bearer token** for a " +
        "member of school staff, and the note must be one they wrote (or the caller must be " +
        "the office); both the note's current child and the one it is being moved to have to " +
        "be within the caller's reach. Anybody else receives `403`.",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["id", "note_attendee_user_id"],
          properties: {
            id: { type: "integer", example: 214 },
            note_attendee_user_id: {
              type: "integer",
              description: "The student's linked user id (`kids.user_id`).",
              example: 903,
            },
            title: {
              type: "string",
              nullable: true,
              example: "Self-feeding milestone",
            },
            description: {
              type: "string",
              nullable: true,
              example:
                "Self-feeding milestone. Ethan finished his whole lunch using his spoon today.",
            },
            note_date: {
              type: "string",
              nullable: true,
              example: "2024-05-10",
            },
            note_time: { type: "string", nullable: true, example: "12:45 PM" },
          },
        },
        {
          example: {
            id: 214,
            note_attendee_user_id: 903,
            title: "Self-feeding milestone",
            description:
              "Self-feeding milestone. Ethan finished his whole lunch using his spoon today.",
            note_date: "2024-05-10",
            note_time: "12:45 PM",
          },
        },
      ),
      responses: {
        "200": ok(
          "Note updated — returns the note id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 214 } },
          },
          {
            message: "Note update successfully.",
            example: {
              data: { id: 214 },
              message: "Note update successfully.",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "422": ERR.validation,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },

  "/api/note/change-status": {
    post: {
      tags: [TAG],
      summary: "Approve or reject a note",
      description:
        "Approve (`status` 1) or reject (`status` 2) a Pending note (legacy `changeStatus`). " +
        "A **reject requires `reject_reason`** (422 otherwise). Approving notifies the " +
        "student's parents; rejecting notifies the note's creator. **Admin / School-Admin " +
        "only** — the decision is the office's, so a Teacher or Parent receives `403` even on " +
        "a note they wrote themselves. **Requires a Bearer token.**",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["id", "status"],
          properties: {
            id: { type: "integer", example: 214 },
            status: {
              type: "integer",
              enum: [1, 2],
              description: "1 Approve · 2 Reject.",
              example: 2,
            },
            reject_reason: {
              type: "string",
              nullable: true,
              description: "Required when `status` is 2 (reject).",
              example:
                "Please add the time of the incident before this can be approved.",
            },
          },
        },
        {
          example: {
            id: 214,
            status: 2,
            reject_reason:
              "Please add the time of the incident before this can be approved.",
          },
        },
      ),
      responses: {
        "200": ok(
          "Status changed.",
          { type: "object", nullable: true, example: null },
          {
            message: "Note rejected request has been submitted successfully.",
            example: {
              data: null,
              message: "Note rejected request has been submitted successfully.",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "422": ERR.validation,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },

  "/api/note/like/{id}/{status}": {
    get: {
      tags: [TAG],
      summary: "Like or unlike a note",
      description:
        "Toggle a like on a note (legacy `noteLike`). Idempotent: `status` 1 likes, 0 unlikes " +
        "(both path parameters). **Requires a Bearer token** (any authenticated account).",
      security: BEARER,
      parameters: [
        noteIdParam,
        pathParam(
          "status",
          "Like action: 1 = like, 0 = unlike.",
          { type: "integer", enum: [0, 1] },
          1,
        ),
      ],
      responses: {
        "200": ok(
          "Like toggled.",
          { type: "object", nullable: true, example: null },
          {
            message: "Note has been liked successfully.",
            example: {
              data: null,
              message: "Note has been liked successfully.",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "422": ERR.validation,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },
};
