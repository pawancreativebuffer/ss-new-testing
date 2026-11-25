/**
 * Assessments endpoints (`/api/assessments/*`) — the Skill/Type → Task/Goal →
 * KidsAssessment → Trial hierarchy. Periods are half-years (P1 Jan–Jun / P2 Jul–Dec)
 * encoded as `"YYYY-1"` / `"YYYY-2"`; trial codes are one of **IND · GP · PP · VP · FP**.
 *
 * Every JSON operation is guarded by `authorizeSchoolApi` — a valid **Bearer token**
 * whose account is in the school tier (Admin / Teacher / School-Admin) is required;
 * other roles receive `403`. Teachers are additionally scoped to their room kids.
 * The PDF `download` accepts **either** a web session cookie (portal "PDF" button)
 * **or** a Bearer token.
 */
import {
  BEARER,
  BEARER_OR_COOKIE,
  ERR,
  fileResponse,
  jsonBody,
  ok,
  pageResultSchema,
  paginationBody,
  pathParam,
  queryParam,
} from "../kit";
import type { PathsObject } from "../types";

const TAG = "Assessments";

/** Assessment trial code enum (config `ASSESSMENT_CODES`). */
const CODE_ENUM = {
  type: "string",
  enum: ["IND", "GP", "PP", "VP", "FP"],
  description:
    "Trial/prompt code — IND Independent · GP Gestural Prompt · PP Partial Physical · " +
    "VP Verbal Prompt · FP Full Physical.",
  example: "IND",
} as const;

/** One selectable half-year period (`listPeriods`). */
const sessionSchema = {
  type: "object",
  properties: {
    session: {
      type: "string",
      description: "Human label for the half-year period.",
      example: "Jan, 2024 - Jun, 2024",
    },
    value: {
      type: "string",
      description:
        'Encoded period value ("YYYY-1" = Jan–Jun · "YYYY-2" = Jul–Dec).',
      example: "2024-1",
    },
  },
} as const;

/** One kid row in the assessment-students list (`AssessmentStudentRow`). */
const studentRowSchema = {
  type: "object",
  properties: {
    kid_id: { type: "integer", example: 128 },
    name: { type: "string", nullable: true, example: "Liam Carter" },
    image_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/images/kids/128.jpg",
    },
    period: { type: "string", example: "Jan, 2024 - Jun, 2024" },
  },
} as const;

/** A single JSON-safe trial (`TrialDTO`). */
const trialSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 901 },
    kid_id: { type: "integer", nullable: true, example: 128 },
    kids_assessments_id: { type: "integer", nullable: true, example: 55 },
    assessments: { ...CODE_ENUM, nullable: true },
    remarks: {
      type: "string",
      nullable: true,
      example: "Completed the task with no prompting.",
    },
    assessment_marks: {
      type: "integer",
      nullable: true,
      description: "Marks awarded for the code (drives the score percentage).",
      example: 3,
    },
  },
} as const;

/** A KidsAssessment header with its trials (`AssessmentWithTrials`). */
const assessmentWithTrialsSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 55 },
    kid_id: { type: "integer", nullable: true, example: 128 },
    task_id: { type: "integer", nullable: true, example: 12 },
    assessments: { ...CODE_ENUM, nullable: true },
    remarks: { type: "string", nullable: true, example: "Improving steadily." },
    kids_assessments_trials: { type: "array", items: trialSchema },
  },
} as const;

/** The student-assessment detail payload (`{ header, rows }`). */
const studentAssessmentSchema = {
  type: "object",
  properties: {
    header: {
      type: "object",
      properties: {
        kid_id: { type: "integer", example: 128 },
        name: { type: "string", nullable: true, example: "Liam Carter" },
        guardian_name: {
          type: "string",
          nullable: true,
          example: "Emma Carter",
        },
        assigned_teacher: { type: "integer", nullable: true, example: 17 },
        teacher_name: {
          type: "string",
          nullable: true,
          example: "Jane Teacher",
        },
        image_url: {
          type: "string",
          nullable: true,
          example: "/api/uploads/images/kids/128.jpg",
        },
        summary: {
          type: "string",
          nullable: true,
          example: "Strong progress on social goals this term.",
        },
        period: { type: "string", example: "Jan, 2024 - Jun, 2024" },
      },
    },
    rows: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kid_id: { type: "integer", example: 128 },
          kid_name: { type: "string", nullable: true, example: "Liam Carter" },
          kidAssessment_id: { type: "integer", nullable: true, example: 55 },
          task_id: { type: "integer", example: 12 },
          task_name: {
            type: "string",
            nullable: true,
            example: "Follows a 2-step instruction",
          },
          skill_name: {
            type: "string",
            nullable: true,
            example: "Receptive Language",
          },
          assessments: { ...CODE_ENUM, nullable: true },
          remarks: {
            type: "string",
            nullable: true,
            example: "Needs verbal prompting.",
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
      },
    },
  },
} as const;

const kidIdParam = pathParam(
  "kidId",
  "Kid (student) id.",
  { type: "integer" },
  128,
);

/**
 * Request body for the assessment-students list (`assessmentStudentsQuerySchema`) — the
 * shared pagination params plus the optional `period` / `teacher` filters. All optional.
 */
const studentsListBodySchema = {
  type: "object",
  properties: {
    ...(paginationBody.properties ?? {}),
    period: {
      type: "string",
      description:
        'Half-year period ("YYYY-1"/"YYYY-2") or "all". Defaults to the current period.',
      example: "2024-1",
    },
    teacher: {
      type: "integer",
      description: "Filter by assigned teacher id.",
      example: 17,
    },
  },
} as const;

const studentsListBodyExample = {
  page: 1,
  pageSize: 20,
  search: "carter",
  period: "2024-1",
  teacher: 17,
};

/**
 * Request body for a student's assessment detail (`studentAssessmentQuerySchema`) — the
 * shared pagination params plus the optional `period`. All optional.
 */
const studentDetailBodySchema = {
  type: "object",
  properties: {
    ...(paginationBody.properties ?? {}),
    period: {
      type: "string",
      description:
        'Half-year period ("YYYY-1"/"YYYY-2"). Defaults to the current period.',
      example: "2024-1",
    },
  },
} as const;

/** Request body for the kid + assessment trials lookup — both ids required. */
const trialsBodySchema = {
  type: "object",
  required: ["id", "kidAssessmentId"],
  properties: {
    id: { type: "integer", description: "Kid (student) id.", example: 128 },
    kidAssessmentId: {
      type: "integer",
      description: "KidsAssessment id.",
      example: 55,
    },
  },
} as const;

export const assessmentsPaths: PathsObject = {
  "/api/assessments/assesments-session": {
    get: {
      tags: [TAG],
      summary: "List assessment periods",
      description:
        "Return the selectable half-year periods (newest first, back to 2020), each with a " +
        'display `session` label and encoded `value` ("YYYY-1"/"YYYY-2"). Mirrors legacy ' +
        "`getAssessmentSession`. **Requires a Bearer token** for a school-tier account " +
        "(Admin / Teacher / School-Admin); other roles receive `403`.",
      security: BEARER,
      responses: {
        "200": ok(
          "The available assessment periods.",
          { type: "array", items: sessionSchema },
          {
            example: {
              data: [
                { session: "Jan, 2024 - Jun, 2024", value: "2024-1" },
                { session: "Jul, 2023 - Dec, 2023", value: "2023-2" },
                { session: "Jan, 2023 - Jun, 2023", value: "2023-1" },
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

  "/api/assessments/assesments-student-list": {
    post: {
      tags: [TAG],
      summary: "List students with goals",
      description:
        "Return a server-paginated list of kids that have at least one goal in the given " +
        "period (mirrors legacy `AssessmentController` index). Pagination plus the optional " +
        "`period` and `teacher` filters are supplied in the JSON request body. Pass " +
        "`period=all` to drop the half-year restriction. Teachers are scoped to their room " +
        "kids; the optional `teacher` filter narrows by assigned teacher. **Requires a Bearer " +
        "token** for a school-tier account; other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(studentsListBodySchema, {
        required: false,
        description:
          "Pagination plus the optional `period` / `teacher` filters.",
        example: studentsListBodyExample,
      }),
      responses: {
        "200": ok(
          "Paginated list of students with goals.",
          pageResultSchema(studentRowSchema),
          {
            example: {
              data: {
                items: [
                  {
                    kid_id: 128,
                    name: "Liam Carter",
                    image_url: "/api/uploads/images/kids/128.jpg",
                    period: "Jan, 2024 - Jun, 2024",
                  },
                ],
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

  "/api/assessments/student-assesments/{id}": {
    post: {
      tags: [TAG],
      summary: "Get a student's assessment detail",
      description:
        "Return one kid's period-scoped goals (with latest code, remark, trial count and " +
        "score) plus a header (guardian, assigned teacher, summary). Mirrors legacy " +
        "`getStudentAssessment`. The optional `period` is supplied in the JSON request body. " +
        "**Requires a Bearer token** for a school-tier account; other roles receive `403`.",
      security: BEARER,
      parameters: [
        pathParam("id", "Kid (student) id.", { type: "integer" }, 128),
      ],
      requestBody: jsonBody(studentDetailBodySchema, {
        required: false,
        description: "Optional `period` (plus pagination).",
        example: { period: "2024-1" },
      }),
      responses: {
        "200": ok("The student's assessment detail.", studentAssessmentSchema, {
          example: {
            data: {
              header: {
                kid_id: 128,
                name: "Liam Carter",
                guardian_name: "Emma Carter",
                assigned_teacher: 17,
                teacher_name: "Jane Teacher",
                image_url: "/api/uploads/images/kids/128.jpg",
                summary: "Strong progress on social goals this term.",
                period: "Jan, 2024 - Jun, 2024",
              },
              rows: [
                {
                  kid_id: 128,
                  kid_name: "Liam Carter",
                  kidAssessment_id: 55,
                  task_id: 12,
                  task_name: "Follows a 2-step instruction",
                  skill_name: "Receptive Language",
                  assessments: "IND",
                  remarks: "Needs verbal prompting.",
                  assessments_trial: 3,
                  score: "60%",
                },
              ],
            },
            message: "OK",
            status: 200,
          },
        }),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "404": ERR.notFound,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/assessments/get-kids-assesments-trials": {
    post: {
      tags: [TAG],
      summary: "List trials for a kid + assessment",
      description:
        "Return every trial recorded for one kid on one KidsAssessment (mirrors legacy " +
        "`getTrials`). The kid `id` + `kidAssessmentId` are supplied in the JSON request " +
        "body. **Requires a Bearer token** for a school-tier account; other roles receive " +
        "`403`.",
      security: BEARER,
      requestBody: jsonBody(trialsBodySchema, {
        description: "The kid `id` + `kidAssessmentId` (both required).",
        example: { id: 128, kidAssessmentId: 55 },
      }),
      responses: {
        "200": ok(
          "The recorded trials.",
          { type: "array", items: trialSchema },
          {
            example: {
              data: [
                {
                  id: 901,
                  kid_id: 128,
                  kids_assessments_id: 55,
                  assessments: "IND",
                  remarks: "Completed the task with no prompting.",
                  assessment_marks: 3,
                },
                {
                  id: 902,
                  kid_id: 128,
                  kids_assessments_id: 55,
                  assessments: "VP",
                  remarks: "Needed a verbal cue.",
                  assessment_marks: 1,
                },
              ],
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

  "/api/assessments/get-multiple-kids-assesments-trials": {
    post: {
      tags: [TAG],
      summary: "Bulk trials for several kids on one goal",
      description:
        "Return the requested kids (restricted to those actually linked to the task) with " +
        "their KidsAssessments and trials for one goal/task (mirrors legacy " +
        "`getMultipleKidsAssesmentsTrials`). **Requires a Bearer token** for a school-tier " +
        "account; other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["taskId", "kidids"],
          properties: {
            taskId: {
              type: "integer",
              description: "Goal/task id.",
              example: 12,
            },
            kidids: {
              type: "array",
              minItems: 1,
              items: { type: "integer" },
              description:
                "Kid ids to fetch (only those linked to the task are returned).",
              example: [128, 129],
            },
          },
        },
        { example: { taskId: 12, kidids: [128, 129] } },
      ),
      responses: {
        "200": ok(
          "The task with the requested kids' assessments and trials.",
          {
            type: "object",
            properties: {
              id: { type: "integer", example: 12 },
              task_name: {
                type: "string",
                nullable: true,
                example: "Follows a 2-step instruction",
              },
              skill_id: { type: "integer", nullable: true, example: 4 },
              kids: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "integer", example: 128 },
                    name: {
                      type: "string",
                      nullable: true,
                      example: "Liam Carter",
                    },
                    kidsAssessments: {
                      type: "array",
                      items: assessmentWithTrialsSchema,
                    },
                  },
                },
              },
            },
          },
          {
            example: {
              data: {
                id: 12,
                task_name: "Follows a 2-step instruction",
                skill_id: 4,
                kids: [
                  {
                    id: 128,
                    name: "Liam Carter",
                    kidsAssessments: [
                      {
                        id: 55,
                        kid_id: 128,
                        task_id: 12,
                        assessments: "IND",
                        remarks: "Improving steadily.",
                        kids_assessments_trials: [
                          {
                            id: 901,
                            kid_id: 128,
                            kids_assessments_id: 55,
                            assessments: "IND",
                            remarks: "No prompting.",
                            assessment_marks: 3,
                          },
                        ],
                      },
                    ],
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
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/assessments/store": {
    post: {
      tags: [TAG],
      summary: "Record assessments + trials",
      description:
        "Create/update assessments and their trials (mirrors legacy `store`). Each block is " +
        "one goal (`task_id`) × kid (`kid_id`): a KidsAssessment is ensured, then each trial " +
        "`code` is written with a cap of 3 trials per code (older trials are overwritten). " +
        "`kidAssessment_trail_id`, `codes` and `remarks` are index-aligned. Notifies the " +
        "kid's parent. **Requires a Bearer token** for a school-tier account; other roles " +
        "receive `403`.",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["assessments"],
          properties: {
            assessments: {
              type: "array",
              minItems: 1,
              items: {
                type: "object",
                required: ["kid_id", "task_id"],
                properties: {
                  kid_id: { type: "integer", example: 128 },
                  task_id: { type: "integer", example: 12 },
                  kidAssessment_id: {
                    type: "integer",
                    nullable: true,
                    description:
                      "Existing KidsAssessment id when editing; omit to create.",
                    example: 55,
                  },
                  kidAssessment_trail_id: {
                    type: "array",
                    description:
                      "Trial ids aligned to `codes` (null → create a new trial).",
                    items: { type: "integer", nullable: true },
                    example: [901, null],
                  },
                  codes: {
                    type: "array",
                    description: "Up to 3 trial codes (legacy `sub-ass`).",
                    items: CODE_ENUM,
                    example: ["IND", "VP"],
                  },
                  remarks: {
                    type: "array",
                    description: "Per-trial remarks aligned to `codes`.",
                    items: { type: "string", nullable: true },
                    example: ["No prompting.", "Needed a verbal cue."],
                  },
                },
              },
            },
          },
        },
        {
          example: {
            assessments: [
              {
                kid_id: 128,
                task_id: 12,
                kidAssessment_id: 55,
                kidAssessment_trail_id: [901, null],
                codes: ["IND", "VP"],
                remarks: ["No prompting.", "Needed a verbal cue."],
              },
            ],
          },
        },
      ),
      responses: {
        "200": ok(
          "Assessments and trials saved.",
          {
            type: "object",
            properties: { ok: { type: "boolean", example: true } },
          },
          {
            message: "Task added successfully.",
            example: {
              data: { ok: true },
              message: "Task added successfully.",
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

  "/api/assessments/update-summary": {
    post: {
      tags: [TAG],
      summary: "Update a student's assessment summary",
      description:
        "Update the free-text summary on a kid's record (mirrors legacy `updateSummary`); " +
        "writes an activity-log entry. **Requires a Bearer token** for a school-tier " +
        "account; other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["id", "summary"],
          properties: {
            id: {
              type: "integer",
              description: "Kid (student) id.",
              example: 128,
            },
            summary: {
              type: "string",
              minLength: 1,
              example: "Strong progress on social goals this term.",
            },
          },
        },
        {
          example: {
            id: 128,
            summary: "Strong progress on social goals this term.",
          },
        },
      ),
      responses: {
        "200": ok(
          "Summary updated — returns the kid id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 128 } },
          },
          {
            message: "Summary updated successfully.",
            example: {
              data: { id: 128 },
              message: "Summary updated successfully.",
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

  "/api/assessments/download/{kidId}": {
    get: {
      tags: [TAG],
      summary: "Download assessment report (PDF)",
      description:
        "Render a student's assessment report as a PDF for a period (mirrors legacy " +
        "`generateAssessmentPDF`). The `period` query param scopes the goals; defaults to " +
        "the current period. Accepts **either** a web session cookie (portal PDF button) " +
        "**or** a Bearer token, for a school-tier account.",
      security: BEARER_OR_COOKIE,
      parameters: [
        kidIdParam,
        queryParam(
          "period",
          'Half-year period ("YYYY-1"/"YYYY-2"). Defaults to the current period.',
          { type: "string" },
          { example: "2024-1" },
        ),
      ],
      responses: {
        "200": fileResponse(
          'The assessment report PDF (`attachment; filename="Assessments.pdf"`).',
        ),
        "400": ERR.badRequest,
        "401": ERR.unauthorized,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },
};
