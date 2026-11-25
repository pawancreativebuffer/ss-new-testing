/**
 * Teachers / Staff endpoints (`/api/staff/*`). Every operation is guarded by
 * `authorizeSchoolApi` — a valid **Bearer token** whose account is in the school tier
 * (Admin / Teacher / School-Admin) is required; other roles receive `403`.
 *
 * `store` / `update` create and keep in sync the **linked `users` login account**
 * (role 2 / Teacher) alongside the `teachers` profile, enforcing email + phone
 * uniqueness. Avatar upload is web-only (the JSON API always stores a null image).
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

const TAG = "Staff";

/** One row in the paginated staff list (`TeacherListItem`). */
const staffListItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 17 },
    name: { type: "string", example: "Jane Teacher" },
    teacher_id: { type: "string", nullable: true, example: "T-017" },
    department: {
      type: "string",
      nullable: true,
      example: "Early Intervention",
    },
    designation: { type: "string", nullable: true, example: "Lead Teacher" },
    gender: { type: "string", nullable: true, example: "Female" },
    disease: {
      type: "integer",
      nullable: true,
      description:
        "Disease/diagnosis specialization id (config `disease_type`).",
      example: 2,
    },
    phone: { type: "string", nullable: true, example: "3055551234" },
    email: {
      type: "string",
      format: "email",
      nullable: true,
      example: "jane@school.org",
    },
    status: {
      type: "integer",
      description: "1 Active · 0 Inactive.",
      example: 1,
    },
    joining_date: { type: "string", nullable: true, example: "2021-08-01" },
    image: {
      type: "string",
      nullable: true,
      example: "storage/images/teachers/17.jpg",
    },
  },
} as const;

/**
 * Request body for the staff list (`teacherListQuerySchema`) — the shared pagination
 * params plus the legacy DataTable filters. All fields are optional; the endpoint applies
 * the documented defaults.
 */
const listBodySchema = {
  type: "object",
  properties: {
    ...(paginationBody.properties ?? {}),
    disease: {
      type: "integer",
      description: "Filter by disease/diagnosis specialization id.",
      example: 2,
    },
    gender: {
      type: "string",
      description: "Filter by gender.",
      example: "Female",
    },
    status: {
      type: "integer",
      description: "Filter by status (1 Active · 0 Inactive).",
      example: 1,
    },
  },
} as const;

const listBodyExample = {
  page: 1,
  pageSize: 20,
  search: "jane",
  sortBy: "name",
  sortDir: "asc",
  status: 1,
};

/** Full staff detail (`TeacherDetail`). */
const staffDetailSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 17 },
    user_id: { type: "integer", nullable: true, example: 42 },
    name: { type: "string", example: "Jane Teacher" },
    teacher_id: { type: "string", nullable: true, example: "T-017" },
    email: {
      type: "string",
      format: "email",
      nullable: true,
      example: "jane@school.org",
    },
    phone: { type: "string", nullable: true, example: "3055551234" },
    gender: { type: "string", nullable: true, example: "Female" },
    dob: { type: "string", nullable: true, example: "1990-04-12" },
    disease: { type: "integer", nullable: true, example: 2 },
    qualification: { type: "string", nullable: true, example: "M.Ed" },
    department: {
      type: "string",
      nullable: true,
      example: "Early Intervention",
    },
    designation: { type: "string", nullable: true, example: "Lead Teacher" },
    experience: { type: "string", nullable: true, example: "5 years" },
    assign_class: { type: "string", nullable: true, example: "Sunrise Room" },
    joining_date: { type: "string", nullable: true, example: "2021-08-01" },
    work_days: {
      oneOf: [
        { type: "string", example: "1,3,5" },
        { type: "array", items: { type: "integer", minimum: 1, maximum: 5 } },
      ],
      nullable: true,
      description:
        "Weekdays worked, 1 Monday to 5 Friday. Null (or every day) is every weekday; a day not listed is never counted as missed.",
    },
    salary: { type: "number", nullable: true, example: 4200 },
    salary_type: {
      type: "string",
      nullable: true,
      description: "Hourly · Weekly · Monthly.",
      example: "Monthly",
    },
    status: {
      type: "integer",
      description: "1 Active · 0 Inactive.",
      example: 1,
    },
    address: { type: "string", nullable: true, example: "123 Main St" },
    city: { type: "string", nullable: true, example: "Fort Lauderdale" },
    state: { type: "string", nullable: true, example: "FL" },
    country: { type: "string", nullable: true, example: "USA" },
    zipcode: { type: "string", nullable: true, example: "33301" },
    image: {
      type: "string",
      nullable: true,
      example: "storage/images/teachers/17.jpg",
    },
    image_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/images/teachers/17.jpg",
    },
    rooms: {
      type: "array",
      description: "Read-only room assignments (owned by the Rooms module).",
      items: { type: "string" },
      example: ["Sunrise Room"],
    },
    created_at: {
      type: "string",
      format: "date-time",
      nullable: true,
      example: "2021-08-01T12:00:00.000Z",
    },
    updated_at: {
      type: "string",
      format: "date-time",
      nullable: true,
      example: "2024-05-10T09:30:00.000Z",
    },
  },
} as const;

/** Shared request body for `store` / `update` (`teacherFormSchema`). */
const staffFormSchema = {
  type: "object",
  required: ["name", "email", "phone"],
  properties: {
    name: { type: "string", minLength: 1, example: "Jane Teacher" },
    email: {
      type: "string",
      format: "email",
      description:
        "Login email for the linked `users` account. Must be unique.",
      example: "jane@school.org",
    },
    phone: {
      type: "string",
      description: "Phone number (normalized server-side). Must be unique.",
      example: "3055551234",
    },
    password: {
      type: "string",
      format: "password",
      minLength: 8,
      description:
        "Login password. **Required on create.** On update, leave blank to keep the current password.",
      example: "Secret123",
    },
    teacher_id: { type: "string", nullable: true, example: "T-017" },
    gender: { type: "string", nullable: true, example: "Female" },
    dob: { type: "string", nullable: true, example: "1990-04-12" },
    disease: { type: "integer", nullable: true, example: 2 },
    qualification: { type: "string", nullable: true, example: "M.Ed" },
    department: {
      type: "string",
      nullable: true,
      example: "Early Intervention",
    },
    designation: { type: "string", nullable: true, example: "Lead Teacher" },
    experience: { type: "string", nullable: true, example: "5 years" },
    assign_class: { type: "string", nullable: true, example: "Sunrise Room" },
    joining_date: { type: "string", nullable: true, example: "2021-08-01" },
    work_days: {
      oneOf: [
        { type: "string", example: "1,3,5" },
        { type: "array", items: { type: "integer", minimum: 1, maximum: 5 } },
      ],
      nullable: true,
      description:
        "Weekdays worked, 1 Monday to 5 Friday. Null (or every day) is every weekday; a day not listed is never counted as missed.",
    },
    salary: { type: "number", nullable: true, example: 4200 },
    salary_type: { type: "string", nullable: true, example: "Monthly" },
    status: {
      type: "integer",
      default: 1,
      description: "1 Active · 0 Inactive.",
      example: 1,
    },
    address: { type: "string", nullable: true, example: "123 Main St" },
    city: { type: "string", nullable: true, example: "Fort Lauderdale" },
    state: { type: "string", nullable: true, example: "FL" },
    country: { type: "string", nullable: true, example: "USA" },
    zipcode: { type: "string", nullable: true, example: "33301" },
  },
} as const;

const staffFormExample = {
  name: "Jane Teacher",
  email: "jane@school.org",
  phone: "3055551234",
  password: "Secret123",
  teacher_id: "T-017",
  gender: "Female",
  department: "Early Intervention",
  designation: "Lead Teacher",
  salary: 4200,
  salary_type: "Monthly",
  status: 1,
};

const staffIdParam = pathParam(
  "id",
  "Teacher (staff) id.",
  { type: "integer" },
  17,
);

export const staffPaths: PathsObject = {
  "/api/staff": {
    post: {
      tags: [TAG],
      summary: "List staff",
      description:
        "Return a server-paginated list of staff members (mirrors legacy `getStaffList`). " +
        "Pagination, debounced search, `disease` / `gender` / `status` filters, and " +
        "allow-listed sorting are supplied in the JSON request body (all fields optional). " +
        "**Requires a Bearer token** for a school-tier account " +
        "(Admin / Teacher / School-Admin); other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(listBodySchema, {
        required: false,
        description:
          "Pagination, search, sort and filter parameters (all optional).",
        example: listBodyExample,
      }),
      responses: {
        "200": ok(
          "Paginated staff list.",
          pageResultSchema(staffListItemSchema),
          {
            example: {
              data: {
                items: [
                  {
                    id: 17,
                    name: "Jane Teacher",
                    teacher_id: "T-017",
                    department: "Early Intervention",
                    designation: "Lead Teacher",
                    gender: "Female",
                    disease: 2,
                    phone: "3055551234",
                    email: "jane@school.org",
                    status: 1,
                    joining_date: "2021-08-01",
                    image: "storage/images/teachers/17.jpg",
                  },
                ],
                page: 1,
                pageSize: 20,
                total: 61,
                totalPages: 4,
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

  "/api/staff/show/{id}": {
    get: {
      tags: [TAG],
      summary: "Get staff detail",
      description:
        "Return the full profile for one staff member, including the linked account email " +
        "and read-only room assignments (mirrors legacy `show`). **Requires a Bearer token** " +
        "for a school-tier account; other roles receive `403`.",
      security: BEARER,
      parameters: [staffIdParam],
      responses: {
        "200": ok("The staff member.", staffDetailSchema, {
          example: {
            data: {
              id: 17,
              user_id: 42,
              name: "Jane Teacher",
              teacher_id: "T-017",
              email: "jane@school.org",
              phone: "3055551234",
              gender: "Female",
              dob: "1990-04-12",
              disease: 2,
              qualification: "M.Ed",
              department: "Early Intervention",
              designation: "Lead Teacher",
              experience: "5 years",
              assign_class: "Sunrise Room",
              joining_date: "2021-08-01",
              salary: 4200,
              salary_type: "Monthly",
              status: 1,
              address: "123 Main St",
              city: "Fort Lauderdale",
              state: "FL",
              country: "USA",
              zipcode: "33301",
              image: "storage/images/teachers/17.jpg",
              image_url: "/api/uploads/images/teachers/17.jpg",
              rooms: ["Sunrise Room"],
              created_at: "2021-08-01T12:00:00.000Z",
              updated_at: "2024-05-10T09:30:00.000Z",
            },
            message: "OK",
            status: 200,
          },
        }),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },

  "/api/staff/store": {
    post: {
      tags: [TAG],
      summary: "Create staff member",
      description:
        "Create a staff member (mirrors legacy `store`). Also **creates a linked `users` " +
        "login account** (role 2 / Teacher, `type=user`) from `name` / `email` / `phone` / " +
        "`password`; **email and phone must be unique** across active users. `password` is " +
        "required here. Body is JSON — avatar upload is web-only, so the API stores a null " +
        "image. **Requires a Bearer token** for a school-tier account; other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(staffFormSchema, { example: staffFormExample }),
      responses: {
        "201": created(
          "Staff member created — returns the new teacher id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 62 } },
          },
          {
            message: "Staff created successfully",
            example: {
              data: { id: 62 },
              message: "Staff created successfully",
              status: 201,
            },
          },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "409": ERR.conflict,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/staff/update/{id}": {
    post: {
      tags: [TAG],
      summary: "Update staff member",
      description:
        "Update a staff member (mirrors legacy `update`). Keeps the **linked `users` login " +
        "account** in sync (creating one if a legacy row lacks it); **email and phone must " +
        "remain unique** across other active users. Leave `password` blank to keep the " +
        "current one. Body is JSON — avatar upload is web-only. **Requires a Bearer token** " +
        "for a school-tier account; other roles receive `403`.",
      security: BEARER,
      parameters: [staffIdParam],
      requestBody: jsonBody(staffFormSchema, {
        example: { ...staffFormExample, password: "" },
      }),
      responses: {
        "200": ok(
          "Staff member updated — returns the teacher id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 17 } },
          },
          {
            message: "Staff updated successfully",
            example: {
              data: { id: 17 },
              message: "Staff updated successfully",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "404": ERR.notFound,
        "409": ERR.conflict,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/staff/delete/{id}": {
    delete: {
      tags: [TAG],
      summary: "Delete staff member",
      description:
        "Soft-delete a staff member (mirrors legacy `delete`; cascades to `room_teachers` " +
        "and writes an activity-log entry). **Requires a Bearer token** for a school-tier " +
        "account; other roles receive `403`.",
      security: BEARER,
      parameters: [staffIdParam],
      responses: {
        "200": ok(
          "Staff member deleted — returns the id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 17 } },
          },
          {
            message: "Staff deleted successfully",
            example: {
              data: { id: 17 },
              message: "Staff deleted successfully",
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
