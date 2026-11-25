/**
 * Skills / assessment "Types" endpoints (`/api/skill/*`). A Skill (called a "Type" in the
 * assessment UI) is the top of the Skill → Task(Goal) → KidsAssessment hierarchy.
 *
 * Every operation is guarded by `authorizeSchoolApi` — a valid **Bearer token** whose
 * account is in the school tier (Admin / Teacher / School-Admin) is required; other roles
 * receive `403`. Mirrors the legacy `SkillController`.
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

const TAG = "Skills";

/** One row in the paginated Skills/Types list (`SkillListItem`). */
const skillListItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 5 },
    skill_name: { type: "string", nullable: true, example: "Communication" },
    associated_task: {
      type: "integer",
      description: "Live count of non-deleted goals (tasks) under this type.",
      example: 8,
    },
  },
} as const;

/** A goal (task) under a type, with its creating teacher (`StudentTypeTask`). */
const studentTypeTaskSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 31 },
    skill_id: { type: "integer", nullable: true, example: 5 },
    task_name: {
      type: "string",
      nullable: true,
      example: "Requests a break using words",
    },
    teacher_name: { type: "string", nullable: true, example: "Jane Teacher" },
  },
} as const;

/** A type assigned to one student, with its goals (`StudentTypeItem`). */
const studentTypeItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 5 },
    skill_name: { type: "string", nullable: true, example: "Communication" },
    associated_task: { type: "integer", example: 8 },
    tasks: { type: "array", items: studentTypeTaskSchema },
  },
} as const;

/** Shared request body for `create` / `update` (`skillFormSchema`). */
const skillFormSchema = {
  type: "object",
  required: ["skill_name"],
  properties: {
    skill_name: {
      type: "string",
      minLength: 1,
      maxLength: 255,
      description: "Type name.",
      example: "Communication",
    },
  },
} as const;

const skillIdParam = pathParam(
  "id",
  "Skill (type) id.",
  { type: "integer" },
  5,
);
const studentIdParam = pathParam(
  "student_id",
  "Student (kid) id whose assigned types to return.",
  { type: "integer" },
  128,
);

export const skillsPaths: PathsObject = {
  "/api/skill/list": {
    post: {
      tags: [TAG],
      summary: "List skills / types",
      description:
        "Return a server-paginated list of skills (assessment types), each with its live " +
        "goal count (mirrors legacy `SkillController@list`). Pagination, debounced search and " +
        "allow-listed sorting are supplied in the JSON request body (all fields optional). " +
        "**Requires a Bearer token** for a school-tier account (Admin / Teacher / " +
        "School-Admin); other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(paginationBody, {
        required: false,
        description: "Pagination, search and sort parameters (all optional).",
        example: { page: 1, pageSize: 20, search: "comm", sortDir: "asc" },
      }),
      responses: {
        "200": ok(
          "Paginated skills/types list.",
          pageResultSchema(skillListItemSchema),
          {
            example: {
              data: {
                items: [
                  { id: 5, skill_name: "Communication", associated_task: 8 },
                  { id: 6, skill_name: "Social Skills", associated_task: 4 },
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

  "/api/skill/create": {
    post: {
      tags: [TAG],
      summary: "Create a skill / type",
      description:
        "Create a skill (assessment type) and write an activity-log entry (mirrors legacy " +
        "`SkillController@store`). **Requires a Bearer token** for a school-tier account; " +
        "other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(skillFormSchema, {
        example: { skill_name: "Communication" },
      }),
      responses: {
        "201": created(
          "Skill created — returns the new id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 13 } },
          },
          {
            message: "Skill added successfully.",
            example: {
              data: { id: 13 },
              message: "Skill added successfully.",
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

  "/api/skill/update": {
    post: {
      tags: [TAG],
      summary: "Update a skill / type",
      description:
        "Update a skill (assessment type) by `id` supplied in the body (mirrors legacy " +
        "`SkillController@update`). **Requires a Bearer token** for a school-tier account; " +
        "other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["id", "skill_name"],
          properties: {
            id: {
              type: "integer",
              description: "Skill (type) id to update.",
              example: 5,
            },
            skill_name: {
              type: "string",
              minLength: 1,
              maxLength: 255,
              example: "Communication",
            },
          },
        },
        { example: { id: 5, skill_name: "Communication & Language" } },
      ),
      responses: {
        "200": ok(
          "Skill updated — returns the id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 5 } },
          },
          {
            message: "Skill updated successfully.",
            example: {
              data: { id: 5 },
              message: "Skill updated successfully.",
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

  "/api/skill/delete/{id}": {
    delete: {
      tags: [TAG],
      summary: "Delete a skill / type",
      description:
        "Soft-delete a skill (assessment type) and write an activity-log entry (mirrors " +
        "legacy `SkillController@delete`). **Requires a Bearer token** for a school-tier " +
        "account; other roles receive `403`.",
      security: BEARER,
      parameters: [skillIdParam],
      responses: {
        "200": ok(
          "Skill deleted — returns the id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 5 } },
          },
          {
            message: "Skill deleted successfully.",
            example: {
              data: { id: 5 },
              message: "Skill deleted successfully.",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },

  "/api/skill/get-student-skill/{student_id}": {
    post: {
      tags: [TAG],
      summary: "List a student's assigned types",
      description:
        "Return the skills (types) assigned to one student, each with its goals and the " +
        "creating teacher (mirrors legacy `SkillController@getTypeAsPerStudent`). " +
        "Server-paginated with debounced search — pagination is supplied in the JSON request " +
        "body (all fields optional). **Requires a Bearer token** for a school-tier account; " +
        "other roles receive `403`.",
      security: BEARER,
      parameters: [studentIdParam],
      requestBody: jsonBody(paginationBody, {
        required: false,
        description: "Pagination, search and sort parameters (all optional).",
        example: { page: 1, pageSize: 20, search: "comm", sortDir: "asc" },
      }),
      responses: {
        "200": ok(
          "Paginated types assigned to the student.",
          pageResultSchema(studentTypeItemSchema),
          {
            example: {
              data: {
                items: [
                  {
                    id: 5,
                    skill_name: "Communication",
                    associated_task: 8,
                    tasks: [
                      {
                        id: 31,
                        skill_id: 5,
                        task_name: "Requests a break using words",
                        teacher_name: "Jane Teacher",
                      },
                    ],
                  },
                ],
                page: 1,
                pageSize: 20,
                total: 3,
                totalPages: 1,
              },
              message: "OK",
              status: 200,
            },
          },
        ),
        "400": ERR.badRequest,
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },
};
