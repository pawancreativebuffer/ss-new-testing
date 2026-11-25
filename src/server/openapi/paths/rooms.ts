/**
 * Rooms (classrooms) endpoints (`/api/room/*`). Every operation is guarded by
 * `authorizeSchoolApi` — a valid **Bearer token** whose account is in the school tier
 * (Admin / Teacher / School-Admin) is required; other roles receive `403`.
 *
 * Reproduces the legacy `RoomController`. "Active" rooms have `deleted_at = null`;
 * "Inactive" rooms are soft-deleted. Deactivate cascades to `room_kids` / `room_teachers`;
 * restore reactivates. Create/update accept the room form (name, room-type radio, capacity,
 * age range) and write an activity-log entry.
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

const TAG = "Rooms";

/** One row in the paginated rooms list (`RoomListItem`). */
const roomListItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 8 },
    name: { type: "string", nullable: true, example: "Sunrise Room" },
    room_type: {
      type: "integer",
      description: "1 Full Time · 0 Part Time.",
      example: 1,
    },
    room_type_label: { type: "string", example: "Full Time" },
    age_range: {
      type: "string",
      nullable: true,
      description:
        "`{sy}yr {sm}mo - {ey}yr {em}mo` when all four age parts are set (legacy format).",
      example: "2yr 0mo - 4yr 0mo",
    },
    assigned_students: {
      type: "integer",
      description: "Count of active `room_kids` assignments.",
      example: 6,
    },
    capacity: { type: "string", nullable: true, example: "10" },
    is_active: {
      type: "boolean",
      description: "`true` when the room is active (`deleted_at = null`).",
      example: true,
    },
  },
} as const;

/**
 * Request body for the rooms list (`roomListQuerySchema`) — the shared pagination params
 * plus the active/inactive `view` toggle. All fields are optional; the endpoint applies
 * the documented defaults.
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
        "Which list to show — active rooms or the soft-deleted (inactive) ones.",
      example: "active",
    },
  },
} as const;

const listBodyExample = {
  page: 1,
  pageSize: 20,
  search: "sunrise",
  sortBy: "name",
  sortDir: "asc",
  view: "active",
};

/** A member (student or teacher) of a room (`RoomMember`). */
const roomMemberSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 128 },
    name: { type: "string", nullable: true, example: "Alex Kid" },
    is_head: {
      type: "boolean",
      description: "Present on teachers — `true` for the room head.",
      example: false,
    },
  },
} as const;

/** Full room detail (`RoomDetail`). */
const roomDetailSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 8 },
    name: { type: "string", nullable: true, example: "Sunrise Room" },
    room_type: {
      type: "integer",
      description: "1 Full Time · 0 Part Time.",
      example: 1,
    },
    room_type_label: { type: "string", example: "Full Time" },
    capacity: { type: "string", nullable: true, example: "10" },
    start_year: { type: "integer", nullable: true, example: 2 },
    start_month: { type: "integer", nullable: true, example: 0 },
    end_year: { type: "integer", nullable: true, example: 4 },
    end_month: { type: "integer", nullable: true, example: 0 },
    age_range: { type: "string", nullable: true, example: "2yr 0mo - 4yr 0mo" },
    is_active: { type: "boolean", example: true },
    students: {
      type: "array",
      description: "Assigned students (active `room_kids`).",
      items: roomMemberSchema,
    },
    teachers: {
      type: "array",
      description: "Assigned staff (active `room_teachers`).",
      items: roomMemberSchema,
    },
  },
} as const;

/** Shared request body for create / update (`roomFormSchema`). */
const roomFormSchema = {
  type: "object",
  required: ["name"],
  properties: {
    name: { type: "string", minLength: 1, example: "Sunrise Room" },
    room_type: {
      type: "integer",
      default: 1,
      description: "Room-type radio — 1 Full Time · 0 Part Time.",
      example: 1,
    },
    capacity: { type: "string", nullable: true, maxLength: 255, example: "10" },
    start_year: {
      type: "integer",
      nullable: true,
      minimum: 0,
      description:
        "Age-range start (years). An empty string is treated as unset.",
      example: 2,
    },
    start_month: { type: "integer", nullable: true, minimum: 0, example: 0 },
    end_year: { type: "integer", nullable: true, minimum: 0, example: 4 },
    end_month: { type: "integer", nullable: true, minimum: 0, example: 0 },
  },
} as const;

const roomFormExample = {
  name: "Sunrise Room",
  room_type: 1,
  capacity: "10",
  start_year: 2,
  start_month: 0,
  end_year: 4,
  end_month: 0,
};

const roomIdParam = pathParam("id", "Room id.", { type: "integer" }, 8);

export const roomsPaths: PathsObject = {
  "/api/room": {
    post: {
      tags: [TAG],
      summary: "List rooms",
      description:
        "Return a server-paginated list of rooms (mirrors legacy `list`). Use `view` to " +
        "switch between **active** rooms and the soft-deleted **inactive** ones. Columns: " +
        "Room Name · Room Type · Age Range · Assigned Students · Capacity. Pagination, " +
        "debounced search, sort and the `view` toggle are supplied in the JSON request body " +
        "(all fields optional). **Requires a Bearer token** for a school-tier account " +
        "(Admin / Teacher / School-Admin); other roles receive `403`. " +
        "**Role-scoped**: a Teacher is answered with the rooms they are assigned to " +
        "(none if they have no room); Admin / School-Admin see every room.",
      security: BEARER,
      requestBody: jsonBody(listBodySchema, {
        required: false,
        description:
          "Pagination, search, sort and the active/inactive view (all optional).",
        example: listBodyExample,
      }),
      responses: {
        "200": ok(
          "Paginated rooms list.",
          pageResultSchema(roomListItemSchema),
          {
            example: {
              data: {
                items: [
                  {
                    id: 8,
                    name: "Sunrise Room",
                    room_type: 1,
                    room_type_label: "Full Time",
                    age_range: "2yr 0mo - 4yr 0mo",
                    assigned_students: 6,
                    capacity: "10",
                    is_active: true,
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
        "403": ERR.forbidden,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/room/{id}": {
    get: {
      tags: [TAG],
      summary: "Get room detail",
      description:
        "Return one room with its assigned students and staff (mirrors legacy `detail`). " +
        "**Requires a Bearer token** for a school-tier account; other roles receive `403`.",
      security: BEARER,
      parameters: [roomIdParam],
      responses: {
        "200": ok("The room.", roomDetailSchema, {
          example: {
            data: {
              id: 8,
              name: "Sunrise Room",
              room_type: 1,
              room_type_label: "Full Time",
              capacity: "10",
              start_year: 2,
              start_month: 0,
              end_year: 4,
              end_month: 0,
              age_range: "2yr 0mo - 4yr 0mo",
              is_active: true,
              students: [{ id: 128, name: "Alex Kid" }],
              teachers: [{ id: 17, name: "Jane Teacher", is_head: true }],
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

  "/api/room/create": {
    post: {
      tags: [TAG],
      summary: "Create room",
      description:
        "Create a room (mirrors legacy `store`) and write an activity-log entry. Body is " +
        "JSON — `name` is required; `room_type` defaults to 1 (Full Time). **Requires a " +
        "Bearer token** for a school-tier account; other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(roomFormSchema, { example: roomFormExample }),
      responses: {
        "201": created(
          "Room created — returns the new room id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 13 } },
          },
          {
            message: "Room created successfully",
            example: {
              data: { id: 13 },
              message: "Room created successfully",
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

  "/api/room/update/{id}": {
    post: {
      tags: [TAG],
      summary: "Update room",
      description:
        "Update a room (mirrors legacy `update`) and write an activity-log entry. Body is " +
        "the same JSON shape as create. **Requires a Bearer token** for a school-tier " +
        "account; other roles receive `403`.",
      security: BEARER,
      parameters: [roomIdParam],
      requestBody: jsonBody(roomFormSchema, { example: roomFormExample }),
      responses: {
        "200": ok(
          "Room updated — returns the id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 8 } },
          },
          {
            message: "Room updated successfully",
            example: {
              data: { id: 8 },
              message: "Room updated successfully",
              status: 200,
            },
          },
        ),
        "400": ERR.badRequest,
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "404": ERR.notFound,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/room/delete/{id}": {
    delete: {
      tags: [TAG],
      summary: "Deactivate room",
      description:
        "Deactivate (soft-delete) a room (mirrors legacy `delete`; cascades to `room_kids` " +
        "and `room_teachers`, and writes an activity-log entry). **Requires a Bearer token** " +
        "for a school-tier account; other roles receive `403`.",
      security: BEARER,
      parameters: [roomIdParam],
      responses: {
        "200": ok(
          "Room deactivated — returns the id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 8 } },
          },
          {
            message: "Room deactivated successfully",
            example: {
              data: { id: 8 },
              message: "Room deactivated successfully",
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

  "/api/room/restore/{id}": {
    post: {
      tags: [TAG],
      summary: "Restore room",
      description:
        "Reactivate (restore) a soft-deleted room (mirrors legacy `restore`) and write an " +
        "activity-log entry. **Requires a Bearer token** for a school-tier account; other " +
        "roles receive `403`.",
      security: BEARER,
      parameters: [roomIdParam],
      responses: {
        "200": ok(
          "Room activated — returns the id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 8 } },
          },
          {
            message: "Room activated successfully",
            example: {
              data: { id: 8 },
              message: "Room activated successfully",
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
};
