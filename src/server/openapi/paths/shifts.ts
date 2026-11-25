/**
 * Shifts endpoints (`/api/shifts/*`). Every operation is guarded by
 * `authorizeSchoolApi` — a valid **Bearer token** whose account is in the school tier
 * (Admin / Teacher / School-Admin) is required; other roles receive `403`.
 *
 * Reproduces the legacy `ShiftController` (web + API, CLAUDE.md §4): create derives
 * nothing it isn't given and defaults `is_active` to true; **update persists only a
 * changed `name`** (times are read-only in the edit modal — legacy parity); deactivate
 * toggles `is_active`; restore clears the soft-delete and re-activates; delete is blocked
 * while assignments or referencing attendance exist.
 */
import {
  BEARER,
  created,
  ERR,
  jsonBody,
  ok,
  pageResultSchema,
  paginationBody,
  pathParam,
} from "../kit";
import type { PathsObject } from "../types";

const TAG = "Shifts";

/** One row in the paginated shifts list (`ShiftListItem`). */
const shiftListItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 3 },
    name: { type: "string", nullable: true, example: "Morning Shift" },
    start_time: {
      type: "string",
      nullable: true,
      description: "Legacy `h:mm A` display of the start time.",
      example: "7:50 AM",
    },
    end_time: {
      type: "string",
      nullable: true,
      description: "Legacy `h:mm A` display of the end time.",
      example: "3:50 PM",
    },
    shift_hours: {
      type: "integer",
      nullable: true,
      description: "Derived whole-hour duration from start→end.",
      example: 8,
    },
    is_active: {
      type: "boolean",
      description:
        "Active = `is_active` and not soft-deleted; Inactive = deactivated.",
      example: true,
    },
  },
} as const;

/** A teacher currently assigned to a shift (`ShiftTeacher`). */
const shiftTeacherSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 17 },
    name: { type: "string", nullable: true, example: "Jane Teacher" },
    image_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/images/teachers/17.jpg",
    },
  },
} as const;

/** Full shift detail with assigned staff (`ShiftDetail`). */
const shiftDetailSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 3 },
    name: { type: "string", nullable: true, example: "Morning Shift" },
    start_time: { type: "string", nullable: true, example: "7:50 AM" },
    end_time: { type: "string", nullable: true, example: "3:50 PM" },
    shift_hours: { type: "integer", nullable: true, example: 8 },
    is_active: { type: "boolean", example: true },
    is_deleted: {
      type: "boolean",
      description: "True when the shift is soft-deleted.",
      example: false,
    },
    created_on: {
      type: "string",
      nullable: true,
      description: 'Legacy "MMM d, yyyy" created-on label.',
      example: "Aug 1, 2021",
    },
    teachers: {
      type: "array",
      description:
        "Staff on their latest `teacher_shift_assignment` for this shift.",
      items: shiftTeacherSchema,
    },
  },
} as const;

/** id + name option row (`list/all`). */
const shiftOptionSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 3 },
    name: { type: "string", nullable: true, example: "Morning Shift" },
  },
} as const;

/** Create request body (`shiftFormSchema`). */
const shiftFormSchema = {
  type: "object",
  required: ["name", "start_time", "end_time", "shift_hours"],
  properties: {
    name: { type: "string", minLength: 1, example: "Morning Shift" },
    start_time: {
      type: "string",
      description:
        "Start time (e.g. `07:50` or `7:50 AM`; parsed server-side).",
      example: "7:50 AM",
    },
    end_time: {
      type: "string",
      description: "End time — must be after `start_time`.",
      example: "3:50 PM",
    },
    shift_hours: {
      type: "integer",
      description:
        "Whole-hour duration; must match the start→end difference (within 0.5h).",
      example: 8,
    },
  },
} as const;

const shiftFormExample = {
  name: "Morning Shift",
  start_time: "7:50 AM",
  end_time: "3:50 PM",
  shift_hours: 8,
};

/** Update request body (`shiftApiUpdateSchema`) — id in body, name only. */
const shiftUpdateSchema = {
  type: "object",
  required: ["id", "name"],
  properties: {
    id: { type: "integer", description: "Shift id to update.", example: 3 },
    name: { type: "string", minLength: 1, example: "Early Morning Shift" },
  },
} as const;

/**
 * Request body for the shifts list (`shiftListQuerySchema`) — the shared pagination params
 * plus the active/inactive `view` toggle. All fields optional.
 */
const listBodySchema = {
  type: "object",
  properties: {
    ...(paginationBody.properties ?? {}),
    view: {
      type: "string",
      enum: ["active", "inactive"],
      default: "active",
      description:
        "Tab: `active` (default) shows active, non-deleted shifts; `inactive` shows deactivated shifts.",
      example: "active",
    },
  },
} as const;

const listBodyExample = {
  page: 1,
  pageSize: 20,
  search: "morning",
  sortBy: "name",
  sortDir: "asc",
  view: "active",
};

/** Request body for the shift-options list (`list/all`) — optional name filter. */
const listAllBodySchema = {
  type: "object",
  properties: {
    search: {
      type: "string",
      description: "Optional free-text filter on the shift name.",
      example: "morning",
    },
  },
} as const;

const shiftIdParam = pathParam("id", "Shift id.", { type: "integer" }, 3);

export const shiftsPaths: PathsObject = {
  "/api/shifts/list": {
    post: {
      tags: [TAG],
      summary: "List shifts",
      description:
        "Return a server-paginated list of shifts (mirrors legacy `list`). Pagination, " +
        "debounced search, allow-listed sorting and the `view` toggle (**Active / Inactive** " +
        "tabs) are supplied in the JSON request body (all optional). **Requires a Bearer " +
        "token** for a school-tier account (Admin / Teacher / School-Admin); other roles " +
        "receive `403`.",
      security: BEARER,
      requestBody: jsonBody(listBodySchema, {
        required: false,
        description:
          "Pagination, search, sort and the active/inactive view (all optional).",
        example: listBodyExample,
      }),
      responses: {
        "200": ok(
          "Paginated shifts list.",
          pageResultSchema(shiftListItemSchema),
          {
            example: {
              data: {
                items: [
                  {
                    id: 3,
                    name: "Morning Shift",
                    start_time: "7:50 AM",
                    end_time: "3:50 PM",
                    shift_hours: 8,
                    is_active: true,
                  },
                ],
                page: 1,
                pageSize: 20,
                total: 4,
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

  "/api/shifts/list/all": {
    post: {
      tags: [TAG],
      summary: "List all shifts (options)",
      description:
        "Return the `id` + `name` of every shift, for dropdowns (mirrors legacy `listAll`). " +
        "Optional `search` (in the JSON request body) narrows by name. **Requires a Bearer " +
        "token** for a school-tier account; other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(listAllBodySchema, {
        required: false,
        description: "Optional `search` filter on the shift name.",
        example: { search: "morning" },
      }),
      responses: {
        "200": ok(
          "Every shift as an id + name option.",
          { type: "array", items: shiftOptionSchema },
          {
            example: {
              data: [
                { id: 3, name: "Morning Shift" },
                { id: 4, name: "Evening Shift" },
              ],
              message: "OK",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "500": ERR.serverError,
      },
    },
  },

  "/api/shifts/show/{id}": {
    get: {
      tags: [TAG],
      summary: "Get shift detail",
      description:
        "Return one shift with its currently assigned staff (mirrors legacy `show`). " +
        "**Requires a Bearer token** for a school-tier account; other roles receive `403`.",
      security: BEARER,
      parameters: [shiftIdParam],
      responses: {
        "200": ok("The shift and its assigned staff.", shiftDetailSchema, {
          example: {
            data: {
              id: 3,
              name: "Morning Shift",
              start_time: "7:50 AM",
              end_time: "3:50 PM",
              shift_hours: 8,
              is_active: true,
              is_deleted: false,
              created_on: "Aug 1, 2021",
              teachers: [
                {
                  id: 17,
                  name: "Jane Teacher",
                  image_url: "/api/uploads/images/teachers/17.jpg",
                },
              ],
            },
            message: "OK",
            status: 200,
          },
        }),
        "400": ERR.badRequest,
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },

  "/api/shifts/store": {
    post: {
      tags: [TAG],
      summary: "Create shift",
      description:
        "Create a shift from `name` + `start_time` / `end_time` + derived `shift_hours` " +
        "(mirrors legacy `store`). `is_active` defaults to true. **Requires a Bearer token** " +
        "for a school-tier account; other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(shiftFormSchema, { example: shiftFormExample }),
      responses: {
        "201": created(
          "Shift created — returns the new shift id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 5 } },
          },
          {
            message: "Shift created successfully.",
            example: {
              data: { id: 5 },
              message: "Shift created successfully.",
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

  "/api/shifts/update": {
    post: {
      tags: [TAG],
      summary: "Update shift name",
      description:
        "Update a shift, identified by `id` **in the body** (mirrors legacy `update`). " +
        "**Only the `name` is persisted** — start/end times are read-only in the edit modal " +
        "(legacy parity). If the name is unchanged the request still returns `200` with the " +
        'message "Nothing to update!.". **Requires a Bearer token** for a school-tier account; ' +
        "other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(shiftUpdateSchema, {
        example: { id: 3, name: "Early Morning Shift" },
      }),
      responses: {
        "200": ok(
          "Shift updated (or unchanged) — returns the shift id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 3 } },
          },
          {
            message: "Shift updated successfully.",
            example: {
              data: { id: 3 },
              message: "Shift updated successfully.",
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

  "/api/shifts/deactivate-shift/{id}": {
    post: {
      tags: [TAG],
      summary: "Deactivate shift",
      description:
        "Set the shift's `is_active` to false, moving it to the Inactive tab (mirrors legacy " +
        "`deactivate`). **Requires a Bearer token** for a school-tier account; other roles " +
        "receive `403`.",
      security: BEARER,
      parameters: [shiftIdParam],
      responses: {
        "200": ok(
          "Shift deactivated — returns the id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 3 } },
          },
          {
            message: "Shift deactivated successfully.",
            example: {
              data: { id: 3 },
              message: "Shift deactivated successfully.",
              status: 200,
            },
          },
        ),
        "400": ERR.badRequest,
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },

  "/api/shifts/restore/{id}": {
    post: {
      tags: [TAG],
      summary: "Restore shift",
      description:
        "Clear the soft-delete and re-activate a shift (mirrors legacy `restore`). " +
        "**Requires a Bearer token** for a school-tier account; other roles receive `403`.",
      security: BEARER,
      parameters: [shiftIdParam],
      responses: {
        "200": ok(
          "Shift restored and re-activated — returns the id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 3 } },
          },
          {
            message: "Shift restored and status updated to active.",
            example: {
              data: { id: 3 },
              message: "Shift restored and status updated to active.",
              status: 200,
            },
          },
        ),
        "400": ERR.badRequest,
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },

  "/api/shifts/delete-shift/{id}": {
    post: {
      tags: [TAG],
      summary: "Delete shift",
      description:
        "Soft-delete a shift (mirrors legacy `destroy`). **Guarded:** the delete is blocked " +
        "with a `400` when the shift still has teacher assignments or referencing attendance " +
        '(e.g. "Cannot delete shift with associated teachers."). **Requires a Bearer token** ' +
        "for a school-tier account; other roles receive `403`.",
      security: BEARER,
      parameters: [shiftIdParam],
      responses: {
        "200": ok(
          "Shift deleted — returns the id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 3 } },
          },
          {
            message: "Shift deleted successfully.",
            example: {
              data: { id: 3 },
              message: "Shift deleted successfully.",
              status: 200,
            },
          },
        ),
        "400": {
          description:
            "Invalid id, shift not found, or delete blocked by associated teachers/attendance.",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ApiEnvelope" },
              example: {
                data: null,
                message: "Cannot delete shift with associated teachers.",
                status: 400,
              },
            },
          },
        },
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "500": ERR.serverError,
      },
    },
  },
};
