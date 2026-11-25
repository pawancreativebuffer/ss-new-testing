/**
 * Roles endpoints (`/api/roles`) — the roles the office writes and gives to
 * staff. School Admin only — no written role reaches them, whatever else it
 * is given. Built-in roles are never changed; School admin and Parent are not
 * listed.
 */
import { BEARER, ERR, jsonBody, ok, pathParam } from "../kit";
import type { PathsObject } from "../types";

const TAG = "Roles";

const LEVELS = ["none", "read", "write", "admin"];
const SCOPES = ["all", "rooms", "assigned", "own_children", "none"];

const roleSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 12 },
    name: { type: "string", example: "Front desk" },
    description: { type: "string", nullable: true },
    scope: { type: "string", enum: SCOPES, example: "rooms" },
    is_system: {
      type: "boolean",
      description: "Built in (Staff) — looked at and copied, never changed.",
    },
    system_key: { type: "string", nullable: true, example: null },
    holders: {
      type: "integer",
      description: "People holding it by assignment.",
      example: 2,
    },
    access: {
      type: "object",
      description: "Every module with its level, `none` filled in.",
      additionalProperties: { type: "string", enum: LEVELS },
      example: { students: "read", notes: "write", payroll: "none" },
    },
  },
};

export const rolesPaths: PathsObject = {
  "/api/roles": {
    get: {
      tags: [TAG],
      summary: "List roles",
      description:
        "The roles on the Roles page — built-in Staff and the school's own — with every module a role can be given (under the menu's headings) and the students a role can be about. **Requires a Bearer token** for School Admin.",
      security: BEARER,
      responses: {
        "200": ok("The roles, the modules and the scopes.", {
          type: "object",
          properties: {
            roles: { type: "array", items: roleSchema },
            modules: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  key: { type: "string", example: "notes" },
                  label: { type: "string", example: "Notes" },
                  group: { type: "string", example: "Communication" },
                  admin: {
                    type: "string",
                    nullable: true,
                    description: "What Admin adds beyond Write.",
                    example: "Approve notes",
                  },
                },
              },
            },
            scopes: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  value: { type: "string", enum: SCOPES },
                  label: { type: "string", example: "Students in their rooms" },
                },
              },
            },
          },
        }),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "500": ERR.serverError,
      },
    },
    post: {
      tags: [TAG],
      summary: "Write or change a role",
      description:
        "Writes a new role, or changes one when `id` is sent. Names are unique and a built-in role is refused. **Requires a Bearer token** for School Admin.",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["name", "scope", "access"],
          properties: {
            id: { type: "integer", description: "The role to change." },
            name: { type: "string", maxLength: 100, example: "Front desk" },
            description: { type: "string", maxLength: 255 },
            scope: { type: "string", enum: SCOPES, example: "rooms" },
            access: {
              type: "object",
              description:
                "Module key → level. At least one module above `none`.",
              additionalProperties: { type: "string", enum: LEVELS },
            },
          },
        },
        {
          example: {
            name: "Front desk",
            description: "Signs children in and out.",
            scope: "all",
            access: { student_attendance: "write", students: "read" },
          },
        },
      ),
      responses: {
        "200": ok("The role's id.", {
          type: "object",
          properties: { id: { type: "integer", example: 12 } },
        }),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },
  "/api/roles/{id}": {
    delete: {
      tags: [TAG],
      summary: "Remove a role",
      description:
        "Soft-deletes a role nobody holds. A built-in role, or one somebody still holds, is refused with `422`. **Requires a Bearer token** for School Admin.",
      security: BEARER,
      parameters: [pathParam("id", "The role's id.")],
      responses: {
        "200": ok("Removed — returns the id.", {
          type: "object",
          properties: { id: { type: "integer", example: 12 } },
        }),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },
};
