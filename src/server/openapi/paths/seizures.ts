/**
 * Track Seizure endpoints (`/api/track-seizure/*`). Medical seizure logs per student —
 * create/update/list/show, per-student logs, delete, and a medical-log PDF download.
 * Mirrors the legacy `TrackSeizureController` (CLAUDE.md §4, Phase 5c).
 */
import {
  BEARER,
  BEARER_OR_COOKIE,
  created,
  ERR,
  fileResponse,
  jsonBody,
  ok,
  pageResultSchema,
  paginationBody,
  pathParam,
} from "../kit";
import type { PathsObject } from "../types";

const TAG = "Seizures";

/** A single seizure log (`SeizureItem`), with eager kid + user names joined in code. */
const seizureItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 501 },
    kid_id: { type: "integer", nullable: true, example: 128 },
    user_id: { type: "integer", nullable: true, example: 42 },
    kid_name: { type: "string", nullable: true, example: "Ethan Miller" },
    user_name: { type: "string", nullable: true, example: "Jane Teacher" },
    start_time: { type: "string", nullable: true, example: "10:15 AM" },
    end_time: { type: "string", nullable: true, example: "10:18 AM" },
    date: { type: "string", nullable: true, example: "2026-07-01" },
    type_of_seizures: {
      type: "string",
      nullable: true,
      example: "Tonic-clonic",
    },
    antecedent: {
      type: "string",
      nullable: true,
      example: "Flashing lights during activity time.",
    },
    postical: {
      type: "string",
      nullable: true,
      description: "Postictal notes (legacy column spelling `postical`).",
      example: "Drowsy and confused for ~10 minutes.",
    },
    medication_given: {
      type: "string",
      nullable: true,
      example: "Diazepam 5mg rectal.",
    },
    status: { type: "integer", example: 1 },
  },
} as const;

const seizureItemExample = {
  id: 501,
  kid_id: 128,
  user_id: 42,
  kid_name: "Ethan Miller",
  user_name: "Jane Teacher",
  start_time: "10:15 AM",
  end_time: "10:18 AM",
  date: "2026-07-01",
  type_of_seizures: "Tonic-clonic",
  antecedent: "Flashing lights during activity time.",
  postical: "Drowsy and confused for ~10 minutes.",
  medication_given: "Diazepam 5mg rectal.",
  status: 1,
};

/** Shared create/update field set (`seizureSchema`). */
const seizureFieldProps = {
  kid_id: {
    type: "integer",
    description: "Student the log belongs to.",
    example: 128,
  },
  user_id: {
    type: "integer",
    nullable: true,
    description:
      "Reporting staff user id. Optional — falls back to the authenticated caller.",
    example: 42,
  },
  start_time: {
    type: "string",
    description: "Seizure start time.",
    example: "10:15 AM",
  },
  end_time: {
    type: "string",
    description: "Seizure end time.",
    example: "10:18 AM",
  },
  date: {
    type: "string",
    description: "Date of the seizure (`yyyy-MM-dd`).",
    example: "2026-07-01",
  },
  type_of_seizures: { type: "string", example: "Tonic-clonic" },
  antecedent: {
    type: "string",
    example: "Flashing lights during activity time.",
  },
  postical: {
    type: "string",
    description: "Postictal notes (legacy column spelling `postical`).",
    example: "Drowsy and confused for ~10 minutes.",
  },
  medication_given: { type: "string", example: "Diazepam 5mg rectal." },
} as const;

const seizureRequired = [
  "kid_id",
  "start_time",
  "end_time",
  "date",
  "type_of_seizures",
  "antecedent",
  "postical",
  "medication_given",
];

const createBodySchema = {
  type: "object",
  required: seizureRequired,
  properties: seizureFieldProps,
} as const;

const updateBodySchema = {
  type: "object",
  required: ["id", ...seizureRequired],
  properties: {
    id: {
      type: "integer",
      description: "Id of the seizure log to update.",
      example: 501,
    },
    ...seizureFieldProps,
  },
} as const;

const seizureBodyExample = {
  kid_id: 128,
  user_id: 42,
  start_time: "10:15 AM",
  end_time: "10:18 AM",
  date: "2026-07-01",
  type_of_seizures: "Tonic-clonic",
  antecedent: "Flashing lights during activity time.",
  postical: "Drowsy and confused for ~10 minutes.",
  medication_given: "Diazepam 5mg rectal.",
};

/**
 * Request body for the seizure-log list (`seizureListQuerySchema`) — the shared pagination
 * params plus the legacy `limit` / `perPage`. All fields optional.
 */
const listBodySchema = {
  type: "object",
  properties: {
    ...(paginationBody.properties ?? {}),
    limit: {
      type: "integer",
      description: "Legacy row limit — `0` returns all rows.",
      example: 0,
    },
    perPage: {
      type: "integer",
      description: "Legacy alias for `pageSize`.",
      example: 20,
    },
  },
} as const;

const listBodyExample = {
  page: 1,
  pageSize: 20,
  search: "ethan",
  sortDir: "asc",
};

const deletedResponse = ok(
  "Seizure log deleted.",
  { type: "object", nullable: true, example: null },
  {
    message: "Track Seizure deleted successfully.",
    example: {
      data: null,
      message: "Track Seizure deleted successfully.",
      status: 200,
    },
  },
);

export const seizuresPaths: PathsObject = {
  "/api/track-seizure/create": {
    post: {
      tags: [TAG],
      summary: "Create a seizure log",
      description:
        "Create a seizure log for a student (legacy API `store`). All fields except `user_id` " +
        "are required. `user_id` is the caller's own: the office may file one on somebody " +
        "else's behalf, and for anybody else the field is ignored and the log is credited to " +
        "whoever is signed in. Fires the parent FCM/in-app notification. **Requires a Bearer " +
        "token** for a school portal role (Admin / Teacher / School Admin), and the student " +
        "must be one the caller may read — anybody else receives `403`.",
      security: BEARER,
      requestBody: jsonBody(createBodySchema, { example: seizureBodyExample }),
      responses: {
        "201": created(
          "Seizure log created — returns the new record id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 501 } },
          },
          {
            message: "Track Seizure has been added successfully.",
            example: {
              data: { id: 501 },
              message: "Track Seizure has been added successfully.",
              status: 201,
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

  "/api/track-seizure/update": {
    post: {
      tags: [TAG],
      summary: "Update a seizure log",
      description:
        "Update an existing seizure log (legacy API `update`). The target row is identified by " +
        "the required `id` in the body; the remaining fields follow the same rules as create. " +
        "Fires the parent 'seizure updated' notification. **Requires a Bearer token** for a " +
        "school portal role (Admin / Teacher / School Admin).",
      security: BEARER,
      requestBody: jsonBody(updateBodySchema, {
        example: { id: 501, ...seizureBodyExample },
      }),
      responses: {
        "200": ok(
          "Seizure log updated.",
          { type: "object", nullable: true, example: null },
          {
            message: "Track Seizure has been updated successfully.",
            example: {
              data: null,
              message: "Track Seizure has been updated successfully.",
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

  "/api/track-seizure/list": {
    post: {
      tags: [TAG],
      summary: "List seizure logs",
      description:
        "Paginated seizure logs ordered id DESC, eager-loading kid + reporting-staff names " +
        "(legacy API `list`). The JSON request body accepts the shared pagination params plus " +
        "the legacy `limit` and `perPage` (aliases `pageSize`) — all optional. `limit=0` once " +
        "returned every row in the school; it is clamped to the shared page ceiling now. " +
        "**Requires a Bearer token** for a school portal role (Admin / Teacher / School " +
        "Admin). The office sees every child; a teacher sees the children in their own " +
        "rooms; anybody else receives an empty page.",
      security: BEARER,
      requestBody: jsonBody(listBodySchema, {
        required: false,
        description:
          "Pagination plus the legacy `limit` / `perPage` (all optional).",
        example: listBodyExample,
      }),
      responses: {
        "200": ok(
          "Paginated seizure logs.",
          pageResultSchema(seizureItemSchema),
          {
            example: {
              data: {
                items: [seizureItemExample],
                page: 1,
                pageSize: 20,
                total: 34,
                totalPages: 2,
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

  "/api/track-seizure/show/{id}": {
    get: {
      tags: [TAG],
      summary: "Get a seizure log",
      description:
        "Return a single seizure log by id, with eager kid + reporting-staff names (legacy API " +
        "`show`). **Requires a Bearer token** for a school portal role (Admin / Teacher / " +
        "School Admin).",
      security: BEARER,
      parameters: [
        pathParam("id", "Seizure log id.", { type: "integer" }, 501),
      ],
      responses: {
        "200": ok("The seizure log.", seizureItemSchema, {
          example: { data: seizureItemExample, message: "OK", status: 200 },
        }),
        "400": ERR.badRequest,
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },

  "/api/track-seizure/get-student-track-seizure/{id}": {
    get: {
      tags: [TAG],
      summary: "List a student's seizure logs",
      description:
        "Return every seizure log for one student, ordered id DESC, eager-loading kid + " +
        "reporting-staff names (legacy API `getTrackSeizureAsPerStudent`). The path `id` is the " +
        "student's `kid_id`. **Child-scoped**: Admin / School-Admin read any child, a Teacher " +
        "the children in their rooms, a Parent their own — anyone else receives `403`.",
      security: BEARER,
      parameters: [
        pathParam("id", "Student id (`kid_id`).", { type: "integer" }, 128),
      ],
      responses: {
        "200": ok(
          "The student's seizure logs.",
          { type: "array", items: seizureItemSchema },
          {
            example: { data: [seizureItemExample], message: "OK", status: 200 },
          },
        ),
        "400": ERR.badRequest,
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "500": ERR.serverError,
      },
    },
  },

  "/api/track-seizure/delete/{id}": {
    delete: {
      tags: [TAG],
      summary: "Delete a seizure log",
      description:
        "Soft-delete a seizure log by id (legacy `delete`). **Requires a Bearer token** for a " +
        "school portal role (Admin / Teacher / School Admin).",
      security: BEARER,
      parameters: [
        pathParam("id", "Seizure log id.", { type: "integer" }, 501),
      ],
      responses: {
        "200": deletedResponse,
        "400": ERR.badRequest,
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
    get: {
      tags: [TAG],
      summary: "Delete a seizure log (GET alias)",
      description:
        "GET alias for the delete operation, kept for mobile-app parity with the legacy " +
        "`GET /track-seizure/delete/{id}` route. Soft-deletes the seizure log by id. **Requires " +
        "a Bearer token** for a school portal role (Admin / Teacher / School Admin).",
      security: BEARER,
      parameters: [
        pathParam("id", "Seizure log id.", { type: "integer" }, 501),
      ],
      responses: {
        "200": deletedResponse,
        "400": ERR.badRequest,
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },

  "/api/track-seizure/download/{kidId}": {
    get: {
      tags: [TAG],
      summary: "Download a student's seizure-log PDF",
      description:
        "Generate and stream the seizure medical-log PDF for one student (legacy " +
        "`downloadTrackSeizure`). The path `kidId` is the student's `kid_id`. Accepts **either** " +
        "a web session cookie (portal 'Download PDF' link) **or** a Bearer token (mobile API); " +
        "the caller must hold a school portal role (Admin / Teacher / School Admin).",
      security: BEARER_OR_COOKIE,
      parameters: [
        pathParam("kidId", "Student id (`kid_id`).", { type: "integer" }, 128),
      ],
      responses: {
        "200": fileResponse("Seizure log PDF.", "application/pdf"),
        "400": ERR.badRequest,
        "401": ERR.unauthorized,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },
};
