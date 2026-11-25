/**
 * Documents endpoints (`/api/documents/*`). Every operation resolves the caller from the
 * **Bearer token** (`getBearerUser`); an unauthenticated request receives `401`. A document
 * is either a **Form & Request** (`type = 1`, audience in `send_to`) or a **Document**
 * (`type = 0`, audience in `assign_to`); explicit recipients live in `document_users` and
 * signatures in `user_sign_documents`.
 *
 * Lists are role-scoped: teachers and families see only what was sent to them (plus the
 * school's older, unaddressed papers), narrowed to one child with `student_id`. `document-detail` follows the same reach: the office opens any
 * document, a teacher one sent to them or by them, a family the forms addressed to families
 * — anything else is `403`. Uploading is Admin / School-Admin only.
 * Both write endpoints are `multipart/form-data` file uploads.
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

const TAG = "Documents";

/** One row in a paginated document / form list (`DocumentListItem`). */
const documentListItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 34 },
    type: {
      type: "integer",
      description: "0 Document · 1 Form & Request.",
      example: 1,
    },
    attachment: {
      type: "string",
      nullable: true,
      example: "storage/documents/enrollment-form.pdf",
    },
    attachment_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/documents/enrollment-form.pdf",
    },
    attachment_size: { type: "string", nullable: true, example: "1.24 MB" },
    audience: {
      type: "string",
      description:
        "Audience label from `send_to` (forms) or `assign_to` (documents).",
      example: "Parents",
    },
    signed_count: {
      type: "integer",
      description: "Number of recorded signatures.",
      example: 5,
    },
    created_at: {
      type: "string",
      nullable: true,
      example: "May 10, 2024, 9:30 AM",
    },
  },
} as const;

/** A row in a document's approval / signer list (`DocumentSignItem`). */
const documentSignItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 12 },
    signed_file_name: {
      type: "string",
      nullable: true,
      example: "storage/documents/signed-34-42.pdf",
    },
    signed_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/documents/signed-34-42.pdf",
    },
    size: { type: "string", nullable: true, example: "1.31 MB" },
    signer_user_id: { type: "integer", nullable: true, example: 42 },
    student_name: { type: "string", nullable: true, example: "Sam Kid" },
    guardian_name: { type: "string", nullable: true, example: "Alex Guardian" },
    guardian_email: {
      type: "string",
      format: "email",
      nullable: true,
      example: "alex@example.com",
    },
    image_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/images/kids/88.jpg",
    },
    created_at: {
      type: "string",
      nullable: true,
      example: "May 12, 2024, 2:15 PM",
    },
  },
} as const;

/** Full detail = a list item plus raw audience ids and the signer list (`DocumentDetail`). */
const documentDetailSchema = {
  type: "object",
  properties: {
    ...documentListItemSchema.properties,
    send_to: {
      type: "integer",
      nullable: true,
      description: "Audience role id for forms (`type = 1`).",
      example: 7,
    },
    assign_to: {
      type: "integer",
      nullable: true,
      description: "Audience role id for documents (`type = 0`).",
      example: null,
    },
    signers: { type: "array", items: documentSignItemSchema },
  },
} as const;

const documentListItemExample = {
  id: 34,
  type: 1,
  attachment: "storage/documents/enrollment-form.pdf",
  attachment_url: "/api/uploads/documents/enrollment-form.pdf",
  attachment_size: "1.24 MB",
  audience: "Parents",
  signed_count: 5,
  created_at: "May 10, 2024, 9:30 AM",
};

const documentIdParam = pathParam(
  "id",
  "Document id.",
  { type: "integer" },
  34,
);

/**
 * Shared request body for both list endpoints (`documentListQuerySchema`) — the pagination
 * params plus the `orderBy` sort preset. `type` is fixed by the endpoint, not the body.
 * All fields optional.
 */
const listBodySchema = {
  type: "object",
  properties: {
    ...(paginationBody.properties ?? {}),
    orderBy: {
      type: "integer",
      enum: [1, 2, 3, 4],
      description:
        "Sort preset: 1 Date ASC · 2 Date DESC · 3 Size ASC · 4 Size DESC (legacy `orderBy`).",
      example: 2,
    },
    start_date: {
      type: "string",
      format: "date",
      description: "Uploaded on or after this day (YYYY-MM-DD).",
      example: "2026-05-01",
    },
    end_date: {
      type: "string",
      format: "date",
      description: "Uploaded on or before this day, the whole day included.",
      example: "2026-05-31",
    },
    student_id: {
      type: "integer",
      description:
        "A `kids.id`. Narrows a Parent / Kid list to one child — rows sent about " +
        "that child, plus anything filed before the child was recorded against the " +
        "recipient. Ignored for staff, who read the school's whole list.",
      example: 164,
    },
    signed: {
      type: "integer",
      enum: [0, 1],
      description:
        "`1` only files somebody has signed, `0` only the ones nobody has. " +
        "Counts signatures on file — the school does not record who was sent it.",
      example: 0,
    },
  },
} as const;

const listBodyExample = {
  page: 1,
  pageSize: 20,
  search: "enrollment",
  orderBy: 2,
};

const listRequestBody = jsonBody(listBodySchema, {
  required: false,
  description:
    "Pagination plus the optional `orderBy` sort preset, `start_date` / `end_date` " +
    "and the `signed` filter.",
  example: listBodyExample,
});

export const documentsPaths: PathsObject = {
  "/api/documents/document-list": {
    post: {
      tags: [TAG],
      summary: "List documents",
      description:
        "Return a server-paginated list of **Documents** (`type = 0`), role-scoped (mirrors " +
        "legacy `getDocumentList`). Teachers see only documents assigned to them; " +
        "Admin / School-Admin (and parents/kids on documents) are unscoped. Pagination, " +
        "debounced search and the `orderBy` sort preset are supplied in the JSON request body " +
        "(all optional). **Requires a Bearer token**; unauthenticated requests receive `401`.",
      security: BEARER,
      requestBody: listRequestBody,
      responses: {
        "200": ok(
          "Paginated document list.",
          pageResultSchema(documentListItemSchema),
          {
            example: {
              data: {
                items: [
                  { ...documentListItemExample, type: 0, audience: "Teachers" },
                ],
                page: 1,
                pageSize: 20,
                total: 18,
                totalPages: 1,
              },
              message: "OK",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/documents/form-and-request-list": {
    post: {
      tags: [TAG],
      summary: "List forms & requests",
      description:
        "Return a server-paginated list of **Forms & Requests** (`type = 1`), role-scoped. " +
        "Teachers see only forms assigned to them; parents see forms targeting parents and kids " +
        "see forms targeting students; Admin / School-Admin are unscoped. Pagination, debounced " +
        "search and the `orderBy` sort preset are supplied in the JSON request body (all " +
        "optional). **Requires a Bearer token**; unauthenticated requests receive `401`.",
      security: BEARER,
      requestBody: listRequestBody,
      responses: {
        "200": ok(
          "Paginated forms & requests list.",
          pageResultSchema(documentListItemSchema),
          {
            example: {
              data: {
                items: [documentListItemExample],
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
        "403": ERR.forbidden,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/documents/document-detail/{id}": {
    get: {
      tags: [TAG],
      summary: "Get document detail",
      description:
        "Return a document plus its **signer / approval list** (from `user_sign_documents`), " +
        "including each signer's student/guardian context (mirrors legacy `documentDetail`). " +
        "Readable by whoever the document reaches: Admin / School-Admin for any document, a " +
        "Teacher for one sent to them or uploaded by them, a Parent / Kid for forms addressed " +
        "to them (a family sees only its own signature in the list). Anything else — or a " +
        "missing document — is answered with `403`.",
      security: BEARER,
      parameters: [documentIdParam],
      responses: {
        "200": ok("The document and its signer list.", documentDetailSchema, {
          example: {
            data: {
              ...documentListItemExample,
              send_to: 7,
              assign_to: null,
              signers: [
                {
                  id: 12,
                  signed_file_name: "storage/documents/signed-34-42.pdf",
                  signed_url: "/api/uploads/documents/signed-34-42.pdf",
                  size: "1.31 MB",
                  signer_user_id: 42,
                  student_name: "Sam Kid",
                  guardian_name: "Alex Guardian",
                  guardian_email: "alex@example.com",
                  image_url: "/api/uploads/images/kids/88.jpg",
                  created_at: "May 12, 2024, 2:15 PM",
                },
              ],
            },
            message: "OK",
            status: 200,
          },
        }),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/documents/add-form-request-or-documents": {
    post: {
      tags: [TAG],
      summary: "Create a form / request or document",
      description:
        "Upload a **Form & Request** (`type = 1`, requires `send_to`) or a **Document** " +
        "(`type = 0`, requires `assign_to`) and assign explicit recipients (mirrors legacy " +
        "`addFormRequestOrDocuments`). Body is **`multipart/form-data`**: the `attachment` file " +
        "is required; repeated `teacher_ids[]` / `kid_ids[]` become `document_users` rows and " +
        "trigger recipient notifications. **Admin / School-Admin only** — a Teacher or Parent " +
        "receives `403`; unauthenticated requests receive `401`.",
      security: BEARER,
      requestBody: formBody(
        {
          type: "object",
          required: ["type", "attachment"],
          properties: {
            type: {
              type: "integer",
              enum: [0, 1],
              description: "0 Document · 1 Form & Request.",
              example: 1,
            },
            send_to: {
              type: "integer",
              description:
                "Audience role id — **required when `type = 1`** (e.g. 7 Parent · 3 Kid · 2 Teacher).",
              example: 7,
            },
            assign_to: {
              type: "integer",
              description: "Audience role id — **required when `type = 0`**.",
              example: 2,
            },
            "teacher_ids[]": {
              type: "array",
              items: { type: "integer" },
              description: "Explicit teacher recipient ids.",
              example: [17],
            },
            "kid_ids[]": {
              type: "array",
              items: { type: "integer" },
              description:
                "Explicit student (kid) ids — resolved to their parents.",
              example: [88, 91],
            },
            attachment: {
              type: "string",
              format: "binary",
              description: "The document / form file (required).",
            },
          },
        },
        { description: "Multipart upload of the document and its recipients." },
      ),
      responses: {
        "200": ok(
          "Document created — returns the new id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 34 } },
          },
          {
            message: "Form & Request has been added successfully.",
            example: {
              data: { id: 34 },
              message: "Form & Request has been added successfully.",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/documents/signed-document/{id}": {
    post: {
      tags: [TAG],
      summary: "Submit a signed document",
      description:
        "Record a signature against a document (mirrors legacy `signedDocument`). Body is " +
        "**`multipart/form-data`** with the signed `file` part (required). The signer's stored " +
        "signature image is stamped onto the base PDF where possible; otherwise the uploaded " +
        "file is stored as-is. A previous signature by the same user is replaced. **Requires a " +
        "Bearer token**; unauthenticated requests receive `401`, and an unknown document `404`.",
      security: BEARER,
      parameters: [documentIdParam],
      requestBody: formBody(
        {
          type: "object",
          required: ["file"],
          properties: {
            file: {
              type: "string",
              format: "binary",
              description: "The signed document file (required).",
            },
          },
        },
        { description: "Multipart upload of the signed file." },
      ),
      responses: {
        "200": ok(
          "Signature recorded — returns the stored file path.",
          {
            type: "object",
            properties: {
              file_path: {
                type: "string",
                nullable: true,
                example: "storage/documents/signed-34-42.pdf",
              },
            },
          },
          {
            message: "Signed document saved successfully.",
            example: {
              data: { file_path: "storage/documents/signed-34-42.pdf" },
              message: "Signed document saved successfully.",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "404": ERR.notFound,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },
};
