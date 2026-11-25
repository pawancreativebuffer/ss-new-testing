/**
 * Tasks / "Goals" endpoints (`/api/task/*`). Goals live under a Skill/Type in the
 * Assessments hierarchy (Skill/Type → Task/Goal → KidsAssessment → Trial) and mirror
 * the legacy `TaskController` (CLAUDE.md §4).
 *
 * Every operation is guarded by `authorizeSchoolApi` — a valid **Bearer token** whose
 * account is in the school tier (Admin / Teacher / School-Admin) is required; other
 * roles receive `403`. Lists and goal details are role-scoped: Teachers see their own
 * plus admins' goals and are restricted to their room kids, while School Admins see all.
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

const TAG = "Tasks";

/** One row in the paginated Goals list (`TaskListItem`). */
const taskListItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 84 },
    task_name: {
      type: "string",
      nullable: true,
      example: "Requests a break using words",
    },
    skill_id: {
      type: "integer",
      nullable: true,
      description: "Parent Skill/Type id.",
      example: 6,
    },
    skill_name: { type: "string", nullable: true, example: "Communication" },
    total_students: {
      type: "integer",
      description:
        "Number of kids assigned to this goal (role-scoped for teachers).",
      example: 5,
    },
  },
} as const;

/** One per-kid assessment row on the Goal-detail table (`AssessmentRow`). */
const assessmentRowSchema = {
  type: "object",
  properties: {
    kid_id: { type: "integer", example: 128 },
    kid_name: { type: "string", nullable: true, example: "Sam Student" },
    kidAssessment_id: { type: "integer", nullable: true, example: 512 },
    task_id: { type: "integer", example: 84 },
    task_name: {
      type: "string",
      nullable: true,
      example: "Requests a break using words",
    },
    skill_name: { type: "string", nullable: true, example: "Communication" },
    assessments: {
      type: "string",
      nullable: true,
      description:
        "Latest selected code on the KidsAssessment (mapped), or null.",
      example: "IND",
    },
    remarks: {
      type: "string",
      nullable: true,
      example: "Great progress this week.",
    },
    assessments_trial: {
      type: "integer",
      description: "Number of trials recorded.",
      example: 3,
    },
    score: {
      type: "string",
      description: "Score percentage string.",
      example: "60%",
    },
  },
} as const;

/** Full Goal detail (`TaskDetail`) plus its per-kid assessment `students` rows. */
const taskDetailSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 84 },
    task_name: {
      type: "string",
      nullable: true,
      example: "Requests a break using words",
    },
    skill_id: { type: "integer", nullable: true, example: 6 },
    skill_name: { type: "string", nullable: true, example: "Communication" },
    kid_ids: {
      type: "array",
      items: { type: "integer" },
      example: [128, 131, 140],
    },
    total_students: { type: "integer", example: 3 },
    students: {
      type: "array",
      description: "Per-kid assessment rows for the goal-detail table.",
      items: assessmentRowSchema,
    },
  },
} as const;

/** Shared request body for create / update (`taskFormSchema`). */
const taskFormSchema = {
  type: "object",
  required: ["task_name", "skill_id"],
  properties: {
    task_name: {
      type: "string",
      minLength: 1,
      maxLength: 255,
      description: "Goal name.",
      example: "Requests a break using words",
    },
    skill_id: {
      type: "integer",
      description: "Parent Skill/Type id.",
      example: 6,
    },
    kids: {
      type: "array",
      description:
        'Kids to assign. Either a list of numeric kid ids, or the single value `["all"]` ' +
        "to assign every kid in scope (all kids for admins; the teacher's room kids for teachers). " +
        "Defaults to an empty list (unassigned goal).",
      items: {
        oneOf: [{ type: "integer" }, { type: "string", enum: ["all"] }],
      },
      example: [128, 131, 140],
    },
  },
} as const;

const taskFormExample = {
  task_name: "Requests a break using words",
  skill_id: 6,
  kids: [128, 131, 140],
};

/**
 * Request body for the goals list (`taskListQuerySchema`) — the shared pagination params
 * plus the optional `skill_id` / `status` filters. All fields optional.
 */
const listBodySchema = {
  type: "object",
  properties: {
    ...(paginationBody.properties ?? {}),
    skill_id: {
      type: "integer",
      description: "Filter by Skill/Type id (omit or `All` = no filter).",
      example: 6,
    },
    status: {
      type: "string",
      enum: ["all", "pending"],
      default: "all",
      description:
        "Filter by status: `all` or `pending` (goals with no assigned kids).",
      example: "all",
    },
  },
} as const;

const listBodyExample = {
  page: 1,
  pageSize: 20,
  search: "break",
  skill_id: 6,
  status: "all",
};

const taskIdParam = pathParam("id", "Task (Goal) id.", { type: "integer" }, 84);

export const tasksPaths: PathsObject = {
  "/api/task/list": {
    post: {
      tags: [TAG],
      summary: "List goals",
      description:
        "Return a server-paginated list of Goals/Tasks (mirrors legacy `list`). Pagination, " +
        "debounced search, a `skill_id` type filter, a `status` filter (`pending` = goals with " +
        "no assigned kids), and allow-listed sorting are supplied in the JSON request body " +
        "(all optional). **Role-scoped:** Teachers see their own plus admins' goals restricted " +
        "to their room kids; School Admins see all. **Requires a Bearer token** for a " +
        "school-tier account (Admin / Teacher / School-Admin); other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(listBodySchema, {
        required: false,
        description:
          "Pagination plus the optional `skill_id` / `status` filters.",
        example: listBodyExample,
      }),
      responses: {
        "200": ok(
          "Paginated goals list.",
          pageResultSchema(taskListItemSchema),
          {
            example: {
              data: {
                items: [
                  {
                    id: 84,
                    task_name: "Requests a break using words",
                    skill_id: 6,
                    skill_name: "Communication",
                    total_students: 5,
                  },
                ],
                page: 1,
                pageSize: 20,
                total: 128,
                totalPages: 7,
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

  "/api/task/task-detail/{id}": {
    get: {
      tags: [TAG],
      summary: "Get goal detail",
      description:
        "Return one Goal/Task with its assigned kids and their per-kid assessment `students` " +
        "rows (mirrors legacy goal detail). **Requires a Bearer token** for a school-tier " +
        "account; other roles receive `403`.",
      security: BEARER,
      parameters: [taskIdParam],
      responses: {
        "200": ok(
          "The goal with its students' assessment rows.",
          taskDetailSchema,
          {
            example: {
              data: {
                id: 84,
                task_name: "Requests a break using words",
                skill_id: 6,
                skill_name: "Communication",
                kid_ids: [128, 131],
                total_students: 2,
                students: [
                  {
                    kid_id: 128,
                    kid_name: "Sam Student",
                    kidAssessment_id: 512,
                    task_id: 84,
                    task_name: "Requests a break using words",
                    skill_name: "Communication",
                    assessments: "IND",
                    remarks: "Great progress this week.",
                    assessments_trial: 3,
                    score: "60%",
                  },
                  {
                    kid_id: 131,
                    kid_name: "Ava Student",
                    kidAssessment_id: null,
                    task_id: 84,
                    task_name: "Requests a break using words",
                    skill_name: "Communication",
                    assessments: null,
                    remarks: null,
                    assessments_trial: 0,
                    score: "0%",
                  },
                ],
              },
              message: "OK",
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

  "/api/task/create": {
    post: {
      tags: [TAG],
      summary: "Create goal",
      description:
        "Create a Goal/Task under a Skill/Type and attach kids (mirrors legacy `create`). Keeps " +
        "the denormalized `skills.associated_task` counter in sync and writes an activity-log " +
        'entry. `kids` may be explicit ids or `["all"]` (all kids for admins; the teacher\'s room ' +
        "kids for teachers). **Requires a Bearer token** for a school-tier account; other roles " +
        "receive `403`.",
      security: BEARER,
      requestBody: jsonBody(taskFormSchema, { example: taskFormExample }),
      responses: {
        "201": created(
          "Goal created — returns the new task id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 84 } },
          },
          {
            message: "Task added successfully.",
            example: {
              data: { id: 84 },
              message: "Task added successfully.",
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

  "/api/task/update": {
    post: {
      tags: [TAG],
      summary: "Update goal",
      description:
        "Update a Goal/Task and re-sync its assigned kids (mirrors legacy `update`). The target " +
        "goal `id` is passed **in the body**. Keeps both the old and new Skill/Type " +
        "`associated_task` counters correct when the type changes, and writes an activity-log " +
        "entry. **Requires a Bearer token** for a school-tier account; other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["id", "task_name", "skill_id"],
          properties: {
            id: {
              type: "integer",
              description: "Task (Goal) id to update.",
              example: 84,
            },
            ...taskFormSchema.properties,
          },
        },
        { example: { id: 84, ...taskFormExample } },
      ),
      responses: {
        "200": ok(
          "Goal updated — returns the task id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 84 } },
          },
          {
            message: "Task updated successfully.",
            example: {
              data: { id: 84 },
              message: "Task updated successfully.",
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

  "/api/task/delete/{id}": {
    delete: {
      tags: [TAG],
      summary: "Delete goal",
      description:
        "Soft-delete a Goal/Task (mirrors legacy `delete`). Detaches its kids, re-syncs the " +
        "Skill/Type `associated_task` counter, and writes an activity-log entry. **Requires a " +
        "Bearer token** for a school-tier account; other roles receive `403`.",
      security: BEARER,
      parameters: [taskIdParam],
      responses: {
        "200": ok(
          "Goal deleted — returns the id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 84 } },
          },
          {
            message: "Task deleted successfully.",
            example: {
              data: { id: 84 },
              message: "Task deleted successfully.",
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
};
