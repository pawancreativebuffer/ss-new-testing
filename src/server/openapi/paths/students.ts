/**
 * Students (Kids) endpoints (`/api/students/*`). The mobile Bearer API for the student
 * roster, the 5-tab onboarding wizard payload, soft-delete, and the medication-log flows.
 * Every route is guarded by `authorizeSchoolApi` (mobile Bearer token, roles 1/2/5), so
 * each carries `security: BEARER` and both a `401` and a role `403`.
 *
 * Authored to match `paths/auth.ts` / `paths/profile.ts`.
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
  queryParam,
} from "../kit";
import type { PathsObject } from "../types";

const TAG = "Students";

/** A single row of the paginated student list (`StudentListItem`). */
const listItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 128 },
    name: { type: "string", example: "Liam Carter" },
    admission_number: {
      type: "string",
      nullable: true,
      example: "ADM-2024-018",
    },
    gender: { type: "string", nullable: true, example: "Male" },
    status: {
      type: "integer",
      description: "1 active · 0 inactive.",
      example: 1,
    },
    disease: {
      type: "string",
      nullable: true,
      example: "Autism Spectrum Disorder",
    },
    joining_date: { type: "string", nullable: true, example: "2024-08-19" },
    guardian_name: { type: "string", nullable: true, example: "Sarah Carter" },
    guardian_phone_number: {
      type: "string",
      nullable: true,
      example: "3055551234",
    },
    image: {
      type: "string",
      nullable: true,
      example: "storage/images/students/128.jpg",
    },
    form_status: {
      type: "string",
      nullable: true,
      description: '"1" when onboarding is complete.',
      example: "1",
    },
    room_name: { type: "string", nullable: true, example: "Sunflower Room" },
    added_by_label: { type: "string", nullable: true, example: "Jane Teacher" },
    attendance_intime: { type: "string", nullable: true, example: "08:02" },
    attendance_outtime: { type: "string", nullable: true, example: "15:10" },
    created_at: {
      type: "string",
      format: "date-time",
      nullable: true,
      example: "2024-08-19T13:45:00.000Z",
    },
  },
} as const;

/**
 * Request body for the student list (`studentListQuerySchema`) — the shared pagination
 * params plus the legacy DataTable filters. All fields are optional; the endpoint applies
 * the documented defaults.
 */
const listBodySchema = {
  type: "object",
  properties: {
    ...(paginationBody.properties ?? {}),
    disease: {
      type: "string",
      description: "Filter by disease/diagnosis label.",
      example: "Autism Spectrum Disorder",
    },
    gender: {
      type: "string",
      description: "Filter by gender.",
      example: "Male",
    },
    status: {
      type: "integer",
      description: "Filter by status (1 active · 0 inactive).",
      example: 1,
    },
    attendance_status: {
      type: "string",
      enum: ["present", "absent"],
      description: "Today's attendance filter.",
      example: "present",
    },
  },
} as const;

const listBodyExample = {
  page: 1,
  pageSize: 20,
  search: "carter",
  sortBy: "name",
  sortDir: "asc",
  status: 1,
};

/** A guardian row on the student detail (`kid_second_parents`). */
const guardianSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 51 },
    name: { type: "string", nullable: true, example: "Sarah Carter" },
    relationship: { type: "string", nullable: true, example: "Mother" },
    phone_number: { type: "string", nullable: true, example: "3055551234" },
    email: { type: "string", nullable: true, example: "sarah@example.com" },
    address: {
      type: "string",
      nullable: true,
      example: "123 Main St, Fort Lauderdale",
    },
    is_primary: { type: "boolean", example: true },
    parent_priority: { type: "integer", nullable: true, example: 1 },
  },
} as const;

/** The full student detail (`StudentDetail`) — abridged to the representative fields. */
const detailSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 128 },
    name: { type: "string", example: "Liam Carter" },
    admission_number: {
      type: "string",
      nullable: true,
      example: "ADM-2024-018",
    },
    dob: { type: "string", nullable: true, example: "2016-03-11" },
    gender: { type: "string", nullable: true, example: "Male" },
    place_of_birth: {
      type: "string",
      nullable: true,
      example: "Fort Lauderdale, FL",
    },
    address: { type: "string", nullable: true, example: "123 Main St" },
    city: { type: "string", nullable: true, example: "Fort Lauderdale" },
    state: { type: "string", nullable: true, example: "FL" },
    country: { type: "string", nullable: true, example: "USA" },
    postcode: { type: "string", nullable: true, example: "33301" },
    status: { type: "integer", example: 1 },
    disease: {
      type: "string",
      nullable: true,
      example: "Autism Spectrum Disorder",
    },
    joining_date: { type: "string", nullable: true, example: "2024-08-19" },
    attend_days: {
      type: "string",
      nullable: true,
      description:
        'ISO weekdays the student attends, comma-separated — 1 Monday to 5 Friday (e.g. "1,2,3,4"). Null means every weekday.',
      example: "1,2,3,4",
    },
    grade: { type: "string", nullable: true, example: "Grade 2" },
    education_mode: { type: "string", nullable: true, example: "Full-time" },
    guardian_name: { type: "string", nullable: true, example: "Sarah Carter" },
    guardian_phone_number: {
      type: "string",
      nullable: true,
      example: "3055551234",
    },
    guardian_email: {
      type: "string",
      nullable: true,
      example: "sarah@example.com",
    },
    em_parent_name: { type: "string", nullable: true, example: "Mark Carter" },
    em_phone_number: { type: "string", nullable: true, example: "3055559876" },
    authorized_pickup: {
      type: "string",
      nullable: true,
      example: "Grandma Ruth",
    },
    allergies: { type: "string", nullable: true, example: "Peanuts" },
    medication: { type: "string", nullable: true, example: "Yes" },
    disability: { type: "string", nullable: true, example: "Speech delay" },
    behaviour: { type: "string", nullable: true, example: "No" },
    accomodation: { type: "string", nullable: true, example: "No" },
    summary: {
      type: "string",
      nullable: true,
      example: "Thrives with visual schedules.",
    },
    form_status: { type: "string", nullable: true, example: "1" },
    image: {
      type: "string",
      nullable: true,
      example: "storage/images/students/128.jpg",
    },
    image_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/images/students/128.jpg",
    },
    assigned_teacher: { type: "integer", nullable: true, example: 17 },
    teacher_name: { type: "string", nullable: true, example: "Jane Teacher" },
    room_id: { type: "integer", nullable: true, example: 4 },
    room_name: { type: "string", nullable: true, example: "Sunflower Room" },
    guardians: { type: "array", items: guardianSchema },
    medications: {
      type: "array",
      description: "Active medications (seeds the edit form).",
      items: {
        type: "object",
        properties: {
          id: { type: "integer", example: 90 },
          name: { type: "string", nullable: true, example: "Risperidone" },
          dosage: { type: "string", nullable: true, example: "0.5 mg" },
          type: { type: "string", nullable: true, example: "Tablet" },
          route: { type: "string", nullable: true, example: "Oral" },
          time: { type: "string", nullable: true, example: "12:00 PM" },
          administer: { type: "string", nullable: true, example: "With food" },
          medication_given_by: { type: "integer", nullable: true, example: 17 },
          medication_given_by_name: {
            type: "string",
            nullable: true,
            example: "Jane Teacher",
          },
        },
      },
    },
    physicians: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "integer", example: 12 },
          name: { type: "string", nullable: true, example: "Dr. Alice Nguyen" },
          email: {
            type: "string",
            nullable: true,
            example: "alice@clinic.org",
          },
          phone: { type: "string", nullable: true, example: "3055550000" },
          type: { type: "string", nullable: true, example: "Pediatrician" },
        },
      },
    },
    created_at: {
      type: "string",
      format: "date-time",
      nullable: true,
      example: "2024-08-19T13:45:00.000Z",
    },
    updated_at: {
      type: "string",
      format: "date-time",
      nullable: true,
      example: "2025-01-04T09:10:00.000Z",
    },
  },
} as const;

/** A guardian entry in the create/update request body. */
const guardianInputSchema = {
  type: "object",
  required: ["name", "phone_number", "email"],
  properties: {
    id: {
      type: "integer",
      description: "Existing guardian id (omit to add).",
      example: 51,
    },
    name: { type: "string", example: "Sarah Carter" },
    relationship: { type: "string", nullable: true, example: "Mother" },
    phone_number: { type: "string", example: "3055551234" },
    email: { type: "string", format: "email", example: "sarah@example.com" },
    address: { type: "string", nullable: true, example: "123 Main St" },
    is_primary: { type: "boolean", default: false, example: true },
    parent_priority: { type: "integer", nullable: true, example: 1 },
  },
} as const;

/** A medication entry in the create/update request body. */
const medicationInputSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 90 },
    name: { type: "string", nullable: true, example: "Risperidone" },
    dosage: { type: "string", nullable: true, example: "0.5 mg" },
    type: { type: "string", nullable: true, example: "Tablet" },
    route: { type: "string", nullable: true, example: "Oral" },
    time: { type: "string", nullable: true, example: "12:00 PM" },
    administer: { type: "string", nullable: true, example: "With food" },
  },
} as const;

/** A physician entry in the create/update request body. */
const physicianInputSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 12 },
    name: { type: "string", nullable: true, example: "Dr. Alice Nguyen" },
    email: { type: "string", nullable: true, example: "alice@clinic.org" },
    phone: { type: "string", nullable: true, example: "3055550000" },
    type: { type: "string", nullable: true, example: "Pediatrician" },
  },
} as const;

/** The full student create/update payload (`studentFormSchema`). */
const studentFormBodySchema = {
  type: "object",
  required: ["name"],
  properties: {
    // Tab 1 — Basic information
    name: { type: "string", example: "Liam Carter" },
    admission_number: {
      type: "string",
      nullable: true,
      example: "ADM-2024-018",
    },
    dob: { type: "string", nullable: true, example: "2016-03-11" },
    gender: { type: "string", nullable: true, example: "Male" },
    place_of_birth: {
      type: "string",
      nullable: true,
      example: "Fort Lauderdale, FL",
    },
    joining_date: { type: "string", nullable: true, example: "2024-08-19" },
    attend_days: {
      oneOf: [
        { type: "string", example: "1,2,3,4" },
        { type: "array", items: { type: "integer", minimum: 1, maximum: 5 } },
      ],
      description:
        "Weekdays the student attends — 1 Monday to 5 Friday. Left out, the days on file stay as they are; all five is stored as every weekday.",
    },
    status: { type: "integer", default: 1, example: 1 },
    disease: {
      type: "string",
      nullable: true,
      example: "Autism Spectrum Disorder",
    },
    assigned_teacher: {
      type: "integer",
      nullable: true,
      description: 'Teacher id ("" → unassigned).',
      example: 17,
    },
    room_id: {
      type: "integer",
      nullable: true,
      description: "Full-time room id.",
      example: 4,
    },
    grade: { type: "string", nullable: true, example: "Grade 2" },
    education_mode: { type: "string", nullable: true, example: "Full-time" },
    // Tab 2 — Address, guardians & emergency contact
    address: { type: "string", nullable: true, example: "123 Main St" },
    street: { type: "string", nullable: true, example: "Apt 4B" },
    city: { type: "string", nullable: true, example: "Fort Lauderdale" },
    state: { type: "string", nullable: true, example: "FL" },
    country: { type: "string", nullable: true, example: "USA" },
    postcode: { type: "string", nullable: true, example: "33301" },
    guardians: { type: "array", items: guardianInputSchema, default: [] },
    em_parent_name: { type: "string", nullable: true, example: "Mark Carter" },
    em_relationship: { type: "string", nullable: true, example: "Father" },
    em_phone_number: {
      type: "string",
      nullable: true,
      description: "Blank or 10 digits.",
      example: "3055559876",
    },
    em_email: { type: "string", nullable: true, example: "mark@example.com" },
    authorized_pickup: {
      type: "string",
      nullable: true,
      example: "Grandma Ruth",
    },
    // Tab 3 — Medical
    allergies: { type: "string", nullable: true, example: "Peanuts" },
    food_cond: { type: "string", nullable: true, example: "No" },
    food_cond_desc: { type: "string", nullable: true, example: null },
    medication: { type: "string", nullable: true, example: "Yes" },
    ditary_rest: { type: "string", nullable: true, example: "Gluten-free" },
    // Tab 4 — Health & disability
    kid_dis: { type: "string", nullable: true, example: "No" },
    kid_dis_desc: { type: "string", nullable: true, example: null },
    disability: { type: "string", nullable: true, example: "Speech delay" },
    disability_desc: {
      type: "string",
      nullable: true,
      example: "Ongoing therapy",
    },
    // Special needs
    behaviour: { type: "string", nullable: true, example: "No" },
    behaviour_desc: { type: "string", nullable: true, example: null },
    accomodation: { type: "string", nullable: true, example: "No" },
    accomodation_desc: { type: "string", nullable: true, example: null },
    summary: {
      type: "string",
      nullable: true,
      example: "Thrives with visual schedules.",
    },
    // Medication step
    medications: { type: "array", items: medicationInputSchema, default: [] },
    physicians: { type: "array", items: physicianInputSchema, default: [] },
  },
} as const;

const studentFormExample = {
  name: "Liam Carter",
  admission_number: "ADM-2024-018",
  dob: "2016-03-11",
  gender: "Male",
  disease: "Autism Spectrum Disorder",
  assigned_teacher: 17,
  room_id: 4,
  guardians: [
    {
      name: "Sarah Carter",
      relationship: "Mother",
      phone_number: "3055551234",
      email: "sarah@example.com",
      is_primary: true,
      parent_priority: 1,
    },
  ],
  medications: [{ name: "Risperidone", dosage: "0.5 mg", time: "12:00 PM" }],
  physicians: [{ name: "Dr. Alice Nguyen", type: "Pediatrician" }],
};

/** A medication-log row (`MedicationLogItem`). */
const medicationLogSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 4501 },
    kid_id: { type: "integer", example: 128 },
    date: { type: "string", nullable: true, example: "2026-07-03" },
    medication_name: { type: "string", nullable: true, example: "Risperidone" },
    medication_time: { type: "string", nullable: true, example: "12:00 PM" },
    dosage: { type: "string", nullable: true, example: "0.5 mg" },
    administer: { type: "string", nullable: true, example: "With food" },
    status: {
      type: "integer",
      description: "0 pending · 1 given.",
      example: 1,
    },
    teacher_name: { type: "string", nullable: true, example: "Jane Teacher" },
  },
} as const;

export const studentsPaths: PathsObject = {
  "/api/students": {
    post: {
      tags: [TAG],
      summary: "List students",
      description:
        "Paginated, searchable student roster mirroring the legacy DataTable. Supports " +
        "disease/gender/status filters plus a today's-attendance filter. Pagination, " +
        "search, sort and filters are supplied in the JSON request body (all fields " +
        "optional). Teachers are scoped to their assigned students; School-Admins/Admins " +
        "see all. **Requires a Bearer token** (roles 1/2/5).",
      security: BEARER,
      requestBody: jsonBody(listBodySchema, {
        required: false,
        description:
          "Pagination, search, sort and filter parameters (all optional).",
        example: listBodyExample,
      }),
      responses: {
        "200": ok(
          "Paginated list of students.",
          pageResultSchema(listItemSchema),
          {
            example: {
              data: {
                items: [
                  {
                    id: 128,
                    name: "Liam Carter",
                    admission_number: "ADM-2024-018",
                    gender: "Male",
                    status: 1,
                    disease: "Autism Spectrum Disorder",
                    joining_date: "2024-08-19",
                    guardian_name: "Sarah Carter",
                    guardian_phone_number: "3055551234",
                    image: "storage/images/students/128.jpg",
                    form_status: "1",
                    room_name: "Sunflower Room",
                    added_by_label: "Jane Teacher",
                    attendance_intime: null,
                    attendance_outtime: null,
                    created_at: "2024-08-19T13:45:00.000Z",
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

  "/api/students/show/{id}": {
    get: {
      tags: [TAG],
      summary: "Get student detail",
      description:
        "Return the full student profile — the 5-tab wizard payload with guardians, " +
        "medications, physicians, assigned teacher and room. " +
        "**Child-scoped**: Admin / School-Admin read any child, a Teacher the children in " +
        "their rooms, a Parent their own — anyone else, or a child outside that reach, " +
        "receives `403`.",
      security: BEARER,
      parameters: [
        pathParam("id", "Student (kid) id.", { type: "integer" }, 128),
      ],
      responses: {
        "200": ok("The student detail.", detailSchema),
        "400": ERR.badRequest,
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },

  "/api/students/create": {
    post: {
      tags: [TAG],
      summary: "Create a student",
      description:
        "Create a student from the onboarding wizard payload — the `kids` row plus " +
        "guardians (`kid_second_parents`), medications, physicians, and full-time room " +
        "assignment. `form_status` is derived server-side. Image upload is web-only " +
        "(JSON here — no file). **Admin / School-Admin only** — a Teacher receives `403`.",
      security: BEARER,
      requestBody: jsonBody(studentFormBodySchema, {
        example: studentFormExample,
      }),
      responses: {
        "201": created(
          "Student created — returns the new id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 128 } },
          },
          {
            message: "Student created successfully",
            example: {
              data: { id: 128 },
              message: "Student created successfully",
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

  "/api/students/update/{id}": {
    post: {
      tags: [TAG],
      summary: "Update a student",
      description:
        "Update an existing student with the full wizard payload (replaces guardians, " +
        "medications, physicians and the room assignment). Image upload is web-only " +
        "(JSON here — no file). **Admin / School-Admin only** — a Teacher receives `403`.",
      security: BEARER,
      parameters: [
        pathParam("id", "Student (kid) id.", { type: "integer" }, 128),
      ],
      requestBody: jsonBody(studentFormBodySchema, {
        example: studentFormExample,
      }),
      responses: {
        "200": ok(
          "Student updated — returns the id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 128 } },
          },
          {
            message: "Student updated successfully",
            example: {
              data: { id: 128 },
              message: "Student updated successfully",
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

  "/api/students/status/{id}": {
    post: {
      tags: [TAG],
      summary: "Activate or deactivate a student",
      description:
        "Set a student's `status` (`1` active, `0` inactive) — the same switch the " +
        "roster has on the web. Kept apart from `students/update`, which rewrites the " +
        "whole record and never touches `status`. **Admin / School-Admin only** — a Teacher " +
        "receives `403`.",
      security: BEARER,
      parameters: [
        pathParam("id", "Student (kid) id.", { type: "integer" }, 128),
      ],
      requestBody: jsonBody(
        {
          type: "object",
          required: ["status"],
          properties: {
            status: {
              type: "integer",
              enum: [0, 1],
              description: "`1` active, `0` inactive.",
              example: 0,
            },
          },
        },
        { example: { status: 0 } },
      ),
      responses: {
        "200": ok(
          "Status changed — returns the id and the status now on file.",
          {
            type: "object",
            properties: {
              id: { type: "integer", example: 128 },
              status: { type: "integer", example: 0 },
            },
          },
          {
            message: "Student deactivated successfully",
            example: {
              data: { id: 128, status: 0 },
              message: "Student deactivated successfully",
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

  "/api/students/delete/{id}": {
    delete: {
      tags: [TAG],
      summary: "Delete a student",
      description:
        "Soft-delete a student (cascades to guardians and room links) and write an " +
        "activity-log entry. **Admin / School-Admin only** — a Teacher receives `403`.",
      security: BEARER,
      parameters: [
        pathParam("id", "Student (kid) id.", { type: "integer" }, 128),
      ],
      responses: {
        "200": ok(
          "Student deleted — returns the id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 128 } },
          },
          {
            message: "Student deleted successfully",
            example: {
              data: { id: 128 },
              message: "Student deleted successfully",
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

  "/api/students/mark-log": {
    post: {
      tags: [TAG],
      summary: "Mark a medication log given",
      description:
        "Mark a `kid_medication_logs` row as administered (status defaults to `1`; " +
        "`added_by` set to the caller). **Requires a Bearer token** (roles 1/2/5).",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["id"],
          properties: {
            id: {
              type: "integer",
              description: "Medication-log id.",
              example: 4501,
            },
            status: {
              type: "integer",
              description: "Optional; defaults to 1 (given).",
              example: 1,
            },
          },
        },
        { example: { id: 4501, status: 1 } },
      ),
      responses: {
        "200": ok(
          "Medication log marked.",
          { type: "object", nullable: true, example: null },
          {
            message: "Medication log mark successfully",
            example: {
              data: null,
              message: "Medication log mark successfully",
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

  "/api/students/add-medicine-admin": {
    post: {
      tags: [TAG],
      summary: "Assign medication administrator",
      description:
        "Set the staff member who administers a given medication " +
        "(`kid_medications.medication_given_by`). Returns the assigned teacher name " +
        '("N/A" when missing). **Requires a Bearer token** (roles 1/2/5).',
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["student_id", "kid_medication_id", "medicine_given_by"],
          properties: {
            student_id: {
              type: "integer",
              description: "Student (kid) id.",
              example: 128,
            },
            kid_medication_id: {
              type: "integer",
              description: "Medication id.",
              example: 90,
            },
            medicine_given_by: {
              type: "integer",
              description: "Teacher id.",
              example: 17,
            },
          },
        },
        {
          example: {
            student_id: 128,
            kid_medication_id: 90,
            medicine_given_by: 17,
          },
        },
      ),
      responses: {
        "200": ok(
          "Medication administrator assigned.",
          {
            type: "object",
            properties: {
              kid_id: { type: "integer", nullable: true, example: 128 },
              medication_id: { type: "integer", example: 90 },
              medication_given_by: {
                type: "integer",
                nullable: true,
                example: 17,
              },
              teacher_name: { type: "string", example: "Jane Teacher" },
            },
          },
          { message: "Medicine admin updated successfully" },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "404": ERR.notFound,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/students/medication-log/{id}": {
    get: {
      tags: [TAG],
      summary: "List a student's medication logs",
      description:
        "Return a kid's medication logs, ordered by id DESC with `teacher_name` joined. " +
        "Auto-generates today's (or `?date=`) rows first and excludes weekends. " +
        "**Child-scoped**: Admin / School-Admin read any child, a Teacher the children in " +
        "their rooms, a Parent their own — anyone else, or a child outside that reach, " +
        "receives `403`.",
      security: BEARER,
      parameters: [
        pathParam("id", "Student (kid) id.", { type: "integer" }, 128),
        queryParam(
          "date",
          "Log date (`yyyy-MM-dd`); defaults to today (America/New_York).",
          {
            type: "string",
            format: "date",
          },
        ),
      ],
      responses: {
        "200": ok(
          "The student's medication logs.",
          { type: "array", items: medicationLogSchema },
          {
            example: {
              data: [
                {
                  id: 4501,
                  kid_id: 128,
                  date: "2026-07-03",
                  medication_name: "Risperidone",
                  medication_time: "12:00 PM",
                  dosage: "0.5 mg",
                  administer: "With food",
                  status: 1,
                  teacher_name: "Jane Teacher",
                },
              ],
              message: "OK",
              status: 200,
            },
          },
        ),
        "400": ERR.badRequest,
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "500": ERR.serverError,
      },
    },
  },
};
