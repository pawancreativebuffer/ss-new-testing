/**
 * Staff assigned to students by name (`/api/students/assigned-staff`,
 * `/api/staff/assigned-students`) — what a role's "Students assigned to them"
 * scope reaches. The same list from either end. School Admin only.
 */
import { BEARER, ERR, jsonBody, ok, pathParam } from "../kit";
import type { PathsObject } from "../types";

const TAG = "Roles";

const staffSchema = {
  type: "object",
  properties: {
    user_id: {
      type: "integer",
      description: "The staff member's login — what an assignment is held by.",
      example: 970,
    },
    teacher_id: { type: "integer", example: 113 },
    name: { type: "string", nullable: true, example: "Pawan Kumar" },
    designation: { type: "string", nullable: true, example: "Therapist" },
    image_url: { type: "string", nullable: true },
  },
};

const studentSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 9 },
    name: { type: "string", nullable: true, example: "Luka Gonzalez" },
    image_url: { type: "string", nullable: true },
    status: { type: "integer", enum: [0, 1], description: "1 active." },
  },
};

const errors = {
  "400": ERR.badRequest,
  "401": ERR.unauthorized,
  "403": ERR.forbidden,
  "404": ERR.notFound,
  "500": ERR.serverError,
};

export const assignmentsPaths: PathsObject = {
  "/api/students/assigned-staff/{id}": {
    get: {
      tags: [TAG],
      summary: "Staff assigned to a student",
      description:
        "The staff who work with this student by name, beside their room. **Requires a Bearer token** for School Admin.",
      security: BEARER,
      parameters: [pathParam("id", "The student's id.")],
      responses: {
        "200": ok("The assigned staff, by name.", {
          type: "array",
          items: staffSchema,
        }),
        ...errors,
      },
    },
    post: {
      tags: [TAG],
      summary: "Set the staff assigned to a student",
      description:
        "`teacher_ids` is the whole list of staff records and replaces the last; somebody taken off is marked, not erased. Records that are gone, or have no login, are dropped. **Requires a Bearer token** for School Admin.",
      security: BEARER,
      parameters: [pathParam("id", "The student's id.")],
      requestBody: jsonBody(
        {
          type: "object",
          required: ["teacher_ids"],
          properties: {
            teacher_ids: {
              type: "array",
              maxItems: 500,
              items: { type: "integer" },
              description: "Staff records (`teachers.id`).",
            },
          },
        },
        { example: { teacher_ids: [113, 41] } },
      ),
      responses: {
        "200": ok("The assigned staff afterwards.", {
          type: "array",
          items: staffSchema,
        }),
        "422": ERR.validation,
        ...errors,
      },
    },
  },
  "/api/staff/assigned-students/{id}": {
    get: {
      tags: [TAG],
      summary: "Students assigned to a member of staff",
      description:
        "The students this member of staff works with by name. **Requires a Bearer token** for School Admin.",
      security: BEARER,
      parameters: [pathParam("id", "The staff record's id (`teachers.id`).")],
      responses: {
        "200": ok("The assigned students, by name.", {
          type: "array",
          items: studentSchema,
        }),
        ...errors,
      },
    },
    post: {
      tags: [TAG],
      summary: "Set the students assigned to a member of staff",
      description:
        "`kid_ids` is the whole list and replaces the last; a student taken off is marked, not erased. Ids that are not live students are dropped. A staff record with no login is refused with `422`. **Requires a Bearer token** for School Admin.",
      security: BEARER,
      parameters: [pathParam("id", "The staff record's id (`teachers.id`).")],
      requestBody: jsonBody(
        {
          type: "object",
          required: ["kid_ids"],
          properties: {
            kid_ids: {
              type: "array",
              maxItems: 500,
              items: { type: "integer" },
            },
          },
        },
        { example: { kid_ids: [9, 3] } },
      ),
      responses: {
        "200": ok("The assigned students afterwards.", {
          type: "array",
          items: studentSchema,
        }),
        "422": ERR.validation,
        ...errors,
      },
    },
  },
};
