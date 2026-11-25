/**
 * Payroll endpoints (`/api/payroll/*`). One row per **teacher-day**: the day's first
 * check-in and last check-out, in/out punctuality, regular vs overtime hours, and the
 * computed regular + overtime pay (legacy `PayrollController::index`, ported to
 * `lib/salary-calc`). Detail lists the day's individual punches.
 *
 * Every operation is guarded by `authorizeSchoolApi` — a valid **Bearer token** whose
 * account is in the school tier (Admin / Teacher / School-Admin) is required; other roles
 * receive `403`. Non-admin teachers are scoped to their own days. `store` and `delete`
 * are additionally **School-Admin only** (`403` for other school-tier roles). The Excel
 * export additionally accepts the web session cookie.
 */
import {
  BEARER,
  BEARER_OR_COOKIE,
  ERR,
  fileResponse,
  formBody,
  jsonBody,
  ok,
  pageResultSchema,
  paginationBody,
  queryParam,
} from "../kit";
import type { PathsObject } from "../types";

const TAG = "Payroll";

/** One teacher-day row in the paginated payroll list (`PayrollItem`). */
const payrollItemSchema = {
  type: "object",
  properties: {
    key: {
      type: "string",
      description: "Synthetic row key (`{teacher_id}|{date_raw}`).",
      example: "17|2024-05-10",
    },
    teacher_id: { type: "integer", example: 17 },
    teacher_name: { type: "string", nullable: true, example: "Jane Teacher" },
    date: {
      type: "string",
      nullable: true,
      description: 'Formatted "MMM d, yyyy".',
      example: "May 10, 2024",
    },
    date_raw: {
      type: "string",
      description: "yyyy-MM-dd (used by the detail / delete calls).",
      example: "2024-05-10",
    },
    shift: { type: "string", nullable: true, example: "Morning Shift" },
    checkin: {
      type: "string",
      nullable: true,
      description: 'First check-in of the day ("h:mm A").',
      example: "7:45 AM",
    },
    checkout: {
      type: "string",
      nullable: true,
      description: 'Last check-out of the day ("h:mm A").',
      example: "4:20 PM",
    },
    instatus: {
      type: "string",
      enum: ["Early", "Late", "On-Time", "Not Completed", "N/A"],
      description: "Check-in punctuality vs the shift start.",
      example: "Early",
    },
    instatus_detail: {
      type: "string",
      description:
        'Magnitude of the in-status (e.g. "0h 5m"); empty when On-Time.',
      example: "0h 5m",
    },
    outstatus: {
      type: "string",
      enum: ["Early", "Late", "On-Time", "Not Completed", "N/A"],
      description: "Check-out punctuality vs the shift end.",
      example: "On-Time",
    },
    outstatus_detail: {
      type: "string",
      description: "Magnitude of the out-status; empty when On-Time.",
      example: "",
    },
    timestatus: {
      type: "string",
      enum: ["Completed", "Not Completed"],
      example: "Completed",
    },
    totalhours: {
      type: "string",
      description: 'Total worked time ("{h}h {m}m").',
      example: "8h 35m",
    },
    regular_minutes: {
      type: "integer",
      description: "Regular (non-overtime) minutes.",
      example: 480,
    },
    overtime: {
      type: "string",
      description: 'Overtime worked ("{h}h {m}m").',
      example: "0h 35m",
    },
    today_salary: {
      type: "number",
      description: "Regular pay for the day.",
      example: 161.54,
    },
    overtime_salary: {
      type: "number",
      description: "Overtime pay for the day.",
      example: 11.78,
    },
  },
} as const;

/** One punch in a teacher-day detail (`PayrollDetailRow`). */
const payrollDetailRowSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 8842 },
    date: { type: "string", nullable: true, example: "May 10, 2024" },
    name: { type: "string", nullable: true, example: "Jane Teacher" },
    checkin: { type: "string", nullable: true, example: "7:45 AM" },
    checkout: { type: "string", nullable: true, example: "4:20 PM" },
    totalhours: { type: "string", example: "8 hrs 35 mins" },
    leave_type: { type: "string", nullable: true, example: "Regular" },
    today_salary: {
      type: "number",
      description:
        "Always 0 here — pay is derived at the day level, not per punch.",
      example: 0,
    },
    remarks: {
      type: "string",
      nullable: true,
      example: "Covered morning session",
    },
  },
} as const;

/** Teacher option for the payroll filter (`TeacherOption`). */
const teacherOptionSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 17 },
    name: { type: "string", nullable: true, example: "Jane Teacher" },
  },
} as const;

/**
 * Request body for the payroll list (`payrollListQuerySchema`) — the shared pagination
 * params plus the optional teacher / date-range / completion filters. All optional.
 */
const listBodySchema = {
  type: "object",
  properties: {
    ...(paginationBody.properties ?? {}),
    teacher_id: {
      type: "integer",
      description: "Filter by teacher id (School-Admin only).",
      example: 17,
    },
    from_date: {
      type: "string",
      format: "date",
      description: "Range start (YYYY-MM-DD).",
      example: "2024-05-01",
    },
    to_date: {
      type: "string",
      format: "date",
      description: "Range end (YYYY-MM-DD).",
      example: "2024-05-31",
    },
    timestatus: {
      type: "string",
      enum: ["all", "completed", "not completed"],
      default: "all",
      description: "Filter by completion status.",
      example: "completed",
    },
  },
} as const;

const listBodyExample = {
  page: 1,
  pageSize: 20,
  teacher_id: 17,
  from_date: "2024-05-01",
  to_date: "2024-05-31",
  timestatus: "completed",
};

/**
 * Request body for the payroll detail (`payrollDetailQuerySchema`) — the teacher-day key.
 * Both fields required.
 */
const showBodySchema = {
  type: "object",
  required: ["teacher_id", "date"],
  properties: {
    teacher_id: { type: "integer", description: "Teacher id.", example: 17 },
    date: {
      type: "string",
      format: "date",
      description: "Day (YYYY-MM-DD).",
      example: "2024-05-10",
    },
  },
} as const;

const payrollItemExample = {
  key: "17|2024-05-10",
  teacher_id: 17,
  teacher_name: "Jane Teacher",
  date: "May 10, 2024",
  date_raw: "2024-05-10",
  shift: "Morning Shift",
  checkin: "7:45 AM",
  checkout: "4:20 PM",
  instatus: "Early",
  instatus_detail: "0h 5m",
  outstatus: "On-Time",
  outstatus_detail: "",
  timestatus: "Completed",
  totalhours: "8h 35m",
  regular_minutes: 480,
  overtime: "0h 35m",
  today_salary: 161.54,
  overtime_salary: 11.78,
};

export const payrollPaths: PathsObject = {
  "/api/payroll/list": {
    post: {
      tags: [TAG],
      summary: "List payroll (teacher-day rows)",
      description:
        "Return a server-paginated list of teacher-day payroll rows (legacy `index`). Each " +
        "row groups the day's punches into a first check-in / last check-out, computes " +
        "in/out punctuality and regular vs overtime hours + pay via `lib/salary-calc`, and " +
        "reports a `timestatus` (Completed / Not Completed). Pagination and the `teacher_id` / " +
        "`from_date` / `to_date` / `timestatus` filters are supplied in the JSON request body " +
        "(all optional). School-Admins may filter by `teacher_id`; **non-admin teachers see " +
        "only their own days** (the `teacher_id` filter is ignored). With no date range, the " +
        "range defaults to **today** for School-Admins and the **current month** for teachers. " +
        "**Requires a Bearer token** for a school-tier account (Admin / Teacher / " +
        "School-Admin); other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(listBodySchema, {
        required: false,
        description:
          "Pagination plus the teacher / date-range / completion filters (all optional).",
        example: listBodyExample,
      }),
      responses: {
        "200": ok(
          "Paginated payroll rows.",
          pageResultSchema(payrollItemSchema),
          {
            example: {
              data: {
                items: [payrollItemExample],
                page: 1,
                pageSize: 20,
                total: 22,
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

  "/api/payroll/show": {
    post: {
      tags: [TAG],
      summary: "Get a teacher-day's punches",
      description:
        "Return the individual attendance punches that make up one teacher-day (legacy " +
        "`show`). Identified by `teacher_id` + `date` in the JSON request body. **Non-admin " +
        "teachers are scoped to their own record** regardless of the `teacher_id` passed. " +
        "**Requires a Bearer token** for a school-tier account; other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(showBodySchema, {
        description:
          "The teacher-day key (`teacher_id` + `date`, both required).",
        example: { teacher_id: 17, date: "2024-05-10" },
      }),
      responses: {
        "200": ok(
          "The day's punches.",
          { type: "array", items: payrollDetailRowSchema },
          {
            example: {
              data: [
                {
                  id: 8842,
                  date: "May 10, 2024",
                  name: "Jane Teacher",
                  checkin: "7:45 AM",
                  checkout: "4:20 PM",
                  totalhours: "8 hrs 35 mins",
                  leave_type: "Regular",
                  today_salary: 0,
                  remarks: "Covered morning session",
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

  "/api/payroll/teachers": {
    get: {
      tags: [TAG],
      summary: "List teacher filter options",
      description:
        "Return the id + name of every teacher, used to populate the payroll `teacher_id` " +
        "filter (School-Admin screen). **Requires a Bearer token** for a school-tier " +
        "account; other roles receive `403`.",
      security: BEARER,
      responses: {
        "200": ok(
          "Teacher options.",
          { type: "array", items: teacherOptionSchema },
          {
            example: {
              data: [
                { id: 17, name: "Jane Teacher" },
                { id: 23, name: "Mark Aide" },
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

  "/api/payroll/store": {
    post: {
      tags: [TAG],
      summary: "Add a teacher-day punch",
      description:
        "Add an attendance punch for a teacher-day from the Payroll screen and recompute the " +
        "day's persisted `salaries` row (legacy `storeAtteAndPayroll`). Body is " +
        "**multipart/form-data**: `teacher_id`, `date`, `intime` (required) with optional " +
        "`outtime` / `leavetype` / `remarks`, plus a **required `sign` image file**. Times " +
        "accept `HH:mm` (24h) or `h:mm A`. Validates that out-time is later than in-time and " +
        "that the range does not overlap the teacher's existing punches for the day. " +
        "**School-Admin only** — a Bearer token for any other role (including other " +
        "school-tier roles) receives `403`.",
      security: BEARER,
      requestBody: formBody(
        {
          type: "object",
          required: ["teacher_id", "date", "intime", "sign"],
          properties: {
            teacher_id: { type: "integer", example: 17 },
            date: { type: "string", format: "date", example: "2024-05-10" },
            intime: {
              type: "string",
              description: "In-time (`HH:mm` or `h:mm A`).",
              example: "07:45",
            },
            outtime: {
              type: "string",
              nullable: true,
              description: "Out-time (`HH:mm` or `h:mm A`).",
              example: "16:20",
            },
            leavetype: {
              type: "string",
              nullable: true,
              description:
                "Leave/attendance type code (Regular · EL · SL · HL · WFH · Un-Approved).",
              example: "Regular",
            },
            remarks: {
              type: "string",
              nullable: true,
              example: "Covered morning session",
            },
            sign: {
              type: "string",
              format: "binary",
              description: "Signature image (required).",
            },
          },
        },
        { description: "multipart/form-data with the signature file." },
      ),
      responses: {
        "200": ok(
          "Punch added — returns the new attendance id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 8843 } },
          },
          {
            message: "Attendance marked successfully!",
            example: {
              data: { id: 8843 },
              message: "Attendance marked successfully!",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "415": {
          description: "Body was not multipart/form-data.",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ApiEnvelope" },
              example: {
                data: null,
                message: "We could not read what was sent. Please try again.",
                status: 415,
              },
            },
          },
        },
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/payroll/delete": {
    post: {
      tags: [TAG],
      summary: "Delete a teacher-day",
      description:
        "Cascade-delete a teacher-day: removes every attendance punch for that " +
        "`teacher_id` + `date` and the derived `salaries` row (legacy " +
        "`deleteAtteAndPayroll`), writing an activity-log entry. **School-Admin only** — a " +
        "Bearer token for any other role receives `403`.",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["teacher_id", "date"],
          properties: {
            teacher_id: { type: "integer", example: 17 },
            date: { type: "string", format: "date", example: "2024-05-10" },
          },
        },
        { example: { teacher_id: 17, date: "2024-05-10" } },
      ),
      responses: {
        "200": ok(
          "Teacher-day deleted.",
          { type: "object", nullable: true, example: null },
          {
            message: "Attendance deleted successfully!",
            example: {
              data: null,
              message: "Attendance deleted successfully!",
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

  "/api/payroll/export": {
    get: {
      tags: [TAG],
      summary: "Export payroll to Excel",
      description:
        "Download the payroll/attendance table as an `.xlsx` file (legacy " +
        "`TeacherAttendanceExport`). Columns: Name · Date · Shift · Check In · In Status · " +
        "Check Out · Out Status · Total Hours · OverTime · [Total Salary · OverTime Salary — " +
        "School-Admin only] · Status. Honours the same filters as the list (`teacher_id`, " +
        "`from_date`, `to_date`, `timestatus`). **Accepts a Bearer token or the web session " +
        "cookie** for a school-tier account; other roles receive `401`.",
      security: BEARER_OR_COOKIE,
      parameters: [
        queryParam(
          "teacher_id",
          "Filter by teacher id (School-Admin only).",
          { type: "integer" },
          { example: 17 },
        ),
        queryParam(
          "from_date",
          "Range start (YYYY-MM-DD).",
          { type: "string", format: "date" },
          { example: "2024-05-01" },
        ),
        queryParam(
          "to_date",
          "Range end (YYYY-MM-DD).",
          { type: "string", format: "date" },
          { example: "2024-05-31" },
        ),
        queryParam(
          "timestatus",
          "Filter by completion status.",
          {
            type: "string",
            enum: ["all", "completed", "not completed"],
            default: "all",
          },
          { example: "completed" },
        ),
      ],
      responses: {
        "200": fileResponse(
          "Payroll/teacher-attendance Excel export.",
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ),
        "401": ERR.unauthorized,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },
};
