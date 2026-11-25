/**
 * Questionnaire endpoints (`/api/questionnaire/*`). Dynamic forms: **questions** (free-text
 * `Input` or `Multiple Choice` with `question_options`) plus per-user **responses**.
 *
 * Every operation resolves the caller from the **Bearer access token** (`getBearerUser`);
 * a missing/invalid token returns `401`. Response answers are stored via
 * `questionnaires.options_ids`: for Multiple Choice a comma-joined list of selected option
 * ids, and for an Input question a single option id whose row holds the typed text.
 */
import {
  BEARER,
  ERR,
  jsonBody,
  ok,
  pageResultSchema,
  paginationParams,
  pathParam,
} from "../kit";
import type { PathsObject } from "../types";

const TAG = "Questionnaire";

/** One selectable option on a question (`question_options`). */
const questionOptionSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 301 },
    answer: { type: "string", nullable: true, example: "Yes" },
  },
} as const;

/** A question with its options (`QuestionItem`). */
const questionItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 12 },
    question: {
      type: "string",
      nullable: true,
      example: "Does the child have any dietary restrictions?",
    },
    input_type: {
      type: "string",
      nullable: true,
      description: "`Input` (free text) or `Multiple Choice`.",
      enum: ["Input", "Multiple Choice"],
      example: "Multiple Choice",
    },
    status: {
      type: "integer",
      description: "1 Active · 0 Inactive.",
      example: 1,
    },
    options: {
      type: "array",
      description: "Empty for Input questions.",
      items: questionOptionSchema,
    },
  },
} as const;

/** A user who has submitted at least one response (`ResponseUserItem`). */
const responseUserItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 88 },
    name: { type: "string", nullable: true, example: "Sam Parent" },
    image_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/images/users/88.jpg",
    },
  },
} as const;

/** One question + this user's selection flags (`getUserQuestionList`). */
const userQuestionItemSchema = {
  type: "object",
  properties: {
    question: {
      type: "object",
      nullable: true,
      properties: {
        id: { type: "integer", example: 12 },
        question: {
          type: "string",
          nullable: true,
          example: "Does the child have any dietary restrictions?",
        },
        input_type: {
          type: "string",
          nullable: true,
          enum: ["Input", "Multiple Choice"],
          example: "Multiple Choice",
        },
      },
    },
    options: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "integer", example: 301 },
          answer: { type: "string", nullable: true, example: "Yes" },
          is_selected: { type: "boolean", example: true },
        },
      },
    },
  },
} as const;

/** Shared question-body properties for create/update (`questionStoreSchema` / `questionUpdateSchema`). */
const questionBodyProps = {
  question: {
    type: "string",
    minLength: 1,
    maxLength: 255,
    example: "Does the child have any dietary restrictions?",
  },
  input_type: {
    type: "string",
    enum: ["Input", "Multiple Choice"],
    example: "Multiple Choice",
  },
  options: {
    type: "array",
    description:
      "Option labels. Required (at least one non-empty) when `input_type` is `Multiple Choice`; ignored for `Input`.",
    items: { type: "string" },
    example: ["Yes", "No"],
  },
} as const;

const questionStoreSchema = {
  type: "object",
  required: ["question", "input_type"],
  properties: questionBodyProps,
} as const;

const questionUpdateSchema = {
  type: "object",
  required: ["id", "question", "input_type"],
  properties: {
    id: {
      type: "integer",
      description: "Id of the question to update.",
      example: 12,
    },
    ...questionBodyProps,
  },
} as const;

/** One answer in a response submission (`answerSchema`). */
const answerSchema = {
  type: "object",
  required: ["question_id"],
  properties: {
    question_id: { type: "integer", example: 12 },
    options_ids: {
      type: "array",
      description:
        "Selected option ids for a Multiple Choice question (stored comma-joined).",
      items: { type: "string" },
      example: ["301"],
    },
    answer: {
      type: "string",
      nullable: true,
      description:
        "Typed text for an Input question (stored as a new option row).",
      example: "Peanut allergy",
    },
  },
} as const;

const storeAnswersSchema = {
  type: "object",
  required: ["data"],
  properties: {
    data: { type: "array", minItems: 1, items: answerSchema },
  },
} as const;

const updateUserAnswersSchema = {
  type: "object",
  required: ["data"],
  properties: {
    data: {
      type: "object",
      required: ["user_id", "answers"],
      properties: {
        user_id: { type: "integer", example: 88 },
        answers: { type: "array", minItems: 1, items: answerSchema },
      },
    },
  },
} as const;

const questionIdParam = pathParam(
  "id",
  "Question id.",
  { type: "integer" },
  12,
);
const userIdParam = pathParam(
  "userId",
  "User id whose answers to fetch.",
  { type: "integer" },
  88,
);

export const questionnairePaths: PathsObject = {
  "/api/questionnaire/questions-list": {
    get: {
      tags: [TAG],
      summary: "List questions",
      description:
        "Return **all** questions with their options (mirrors legacy `getQuestionslist`). " +
        "Not paginated. **Requires a Bearer token**; a missing/invalid token returns `401`.",
      security: BEARER,
      responses: {
        "200": ok(
          "All questions with options.",
          { type: "array", items: questionItemSchema },
          {
            example: {
              data: [
                {
                  id: 12,
                  question: "Does the child have any dietary restrictions?",
                  input_type: "Multiple Choice",
                  status: 1,
                  options: [
                    { id: 301, answer: "Yes" },
                    { id: 302, answer: "No" },
                  ],
                },
                {
                  id: 13,
                  question: "Please describe any behavioral goals.",
                  input_type: "Input",
                  status: 1,
                  options: [],
                },
              ],
              message: "OK",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "500": ERR.serverError,
      },
    },
  },

  "/api/questionnaire/store": {
    post: {
      tags: [TAG],
      summary: "Create a question",
      description:
        "Create a question (mirrors legacy `store`). When `input_type` is `Multiple Choice`, " +
        "at least one non-empty `options` entry is required and each becomes a `question_options` " +
        "row; `Input` questions ignore `options`. **Admin / School-Admin only** — a Teacher or " +
        "Parent receives `403`, and a missing/invalid token `401`.",
      security: BEARER,
      requestBody: jsonBody(questionStoreSchema, {
        example: {
          question: "Does the child have any dietary restrictions?",
          input_type: "Multiple Choice",
          options: ["Yes", "No"],
        },
      }),
      responses: {
        "200": ok(
          "Question created — returns the new question id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 12 } },
          },
          {
            message: "Question created successfully.",
            example: {
              data: { id: 12 },
              message: "Question created successfully.",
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

  "/api/questionnaire/update": {
    post: {
      tags: [TAG],
      summary: "Update a question",
      description:
        "Update a question by `id` (mirrors legacy `update`). The existing options are replaced: " +
        "`Input` drops them, `Multiple Choice` re-creates them from `options`. **Admin / " +
        "School-Admin only** — a Teacher or Parent receives `403`, and a missing/invalid " +
        "token `401`.",
      security: BEARER,
      requestBody: jsonBody(questionUpdateSchema, {
        example: {
          id: 12,
          question: "Does the child have any dietary restrictions?",
          input_type: "Multiple Choice",
          options: ["Yes", "No", "Unsure"],
        },
      }),
      responses: {
        "200": ok(
          "Question updated — returns the question id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 12 } },
          },
          {
            message: "Question updated successfully.",
            example: {
              data: { id: 12 },
              message: "Question updated successfully.",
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

  "/api/questionnaire/delete/{id}": {
    delete: {
      tags: [TAG],
      summary: "Delete a question",
      description:
        "Soft-delete a question (mirrors legacy `delete`). **Admin / School-Admin only** — a " +
        "Teacher or Parent receives `403`, and a missing/invalid token `401`.",
      security: BEARER,
      parameters: [questionIdParam],
      responses: {
        "200": ok(
          "Question deleted — returns the id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 12 } },
          },
          {
            message: "Question deleted successfully.",
            example: {
              data: { id: 12 },
              message: "Question deleted successfully.",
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

  "/api/questionnaire/get-questionnaire-user-list": {
    get: {
      tags: [TAG],
      summary: "List responding users",
      description:
        "Return a server-paginated, searchable list of users who have submitted at least one " +
        "questionnaire response (mirrors legacy `getQuestionnaireUserList`). **Admin / " +
        "School-Admin only** — a Teacher or Parent receives `403`. **Requires a Bearer " +
        "token**; a missing/invalid token returns `401`.",
      security: BEARER,
      parameters: [...paginationParams],
      responses: {
        "200": ok(
          "Paginated list of responding users.",
          pageResultSchema(responseUserItemSchema),
          {
            example: {
              data: {
                items: [
                  {
                    id: 88,
                    name: "Sam Parent",
                    image_url: "/api/uploads/images/users/88.jpg",
                  },
                ],
                page: 1,
                pageSize: 20,
                total: 24,
                totalPages: 2,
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

  "/api/questionnaire/user-question-list/{userId}": {
    get: {
      tags: [TAG],
      summary: "Get a user's questions & answers",
      description:
        "Return the questions this user has responded to, each with its options flagged " +
        "`is_selected` (mirrors legacy `getUserQuestionList`). Somebody's answers are open to " +
        "them and to the school office — any other caller receives `403`. **Requires a Bearer " +
        "token**; a missing/invalid token returns `401`.",
      security: BEARER,
      parameters: [userIdParam],
      responses: {
        "200": ok(
          "The user's questions with selection flags.",
          { type: "array", items: userQuestionItemSchema },
          {
            example: {
              data: [
                {
                  question: {
                    id: 12,
                    question: "Does the child have any dietary restrictions?",
                    input_type: "Multiple Choice",
                  },
                  options: [
                    { id: 301, answer: "Yes", is_selected: true },
                    { id: 302, answer: "No", is_selected: false },
                  ],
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

  "/api/questionnaire/store-questionnaire-ans": {
    post: {
      tags: [TAG],
      summary: "Submit answers",
      description:
        "Save the **authenticated user's** answers (mirrors legacy `storeQuestionnaireAns`). " +
        "For a Multiple Choice question send `options_ids`; for an Input question send `answer` " +
        "(stored as a new option row). **Requires a Bearer token**; a missing/invalid token " +
        "returns `401`.",
      security: BEARER,
      requestBody: jsonBody(storeAnswersSchema, {
        example: {
          data: [
            { question_id: 12, options_ids: ["301"] },
            { question_id: 13, answer: "Peanut allergy" },
          ],
        },
      }),
      responses: {
        "200": ok(
          "Answers saved.",
          { type: "object", nullable: true, example: null },
          {
            message: "Questionnaires saved successfully",
            example: {
              data: null,
              message: "Questionnaires saved successfully",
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

  "/api/questionnaire/update-user-questions": {
    post: {
      tags: [TAG],
      summary: "Replace a user's answers",
      description:
        "Delete the given user's existing responses and store the supplied answers (mirrors " +
        "legacy `updateUserQuestions`). The `user_id` in the body has to be the caller's own " +
        "unless the caller is the office — this replaces a daily health screening, and it was " +
        "possible to aim it at another family. Anybody else receives `403`. **Requires a " +
        "Bearer token**; a missing/invalid token returns `401`.",
      security: BEARER,
      requestBody: jsonBody(updateUserAnswersSchema, {
        example: {
          data: {
            user_id: 88,
            answers: [
              { question_id: 12, options_ids: ["302"] },
              { question_id: 13, answer: "Updated goals" },
            ],
          },
        },
      }),
      responses: {
        "200": ok(
          "Answers replaced.",
          { type: "object", nullable: true, example: null },
          {
            message: "Questions updated successfully!",
            example: {
              data: null,
              message: "Questions updated successfully!",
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
};
