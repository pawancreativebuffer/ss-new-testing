/**
 * Attendance endpoints (`/api/attendance/*`). Every operation is guarded by
 * `authorizeSchoolApi` — a valid **Bearer token** whose account is in the school tier
 * (Admin / Teacher / School-Admin) is required; other roles receive `403`. Non-admin
 * teachers are additionally scoped to their assigned students (`resolveTeacherKidScope`).
 *
 * Reproduces the legacy `AttendancesController` + `AttendanceQrController` behavior
 * (CLAUDE.md §4). Status codes: `0` Absent · `1` Present · `2` Half · `3` Late; the
 * attendance `type` column is `1` Teacher · `2` Student. `check-in` is the QR + GPS
 * teacher check-in/out — it validates QR freshness → GPS accuracy → geofence in the
 * service and, per legacy parity, always returns `200` with an `{ ok, status, message,
 * failure_reason, distance }` envelope (a stale QR / out-of-range attempt is `ok: false`,
 * not an HTTP error). Attendance rows are **hard-deleted** (legacy parity).
 */
import {
  BEARER,
  ERR,
  jsonBody,
  ok,
  pageResultSchema,
  paginationBody,
  pathParam,
} from "../kit";
import type { PathsObject } from "../types";

const TAG = "Attendance";

/** One row in the student-attendance roster (`StudentAttendanceItem`). */
const studentAttendanceItemSchema = {
  type: "object",
  properties: {
    kid_id: { type: "integer", example: 128 },
    name: { type: "string", nullable: true, example: "Liam Carter" },
    image_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/images/kids/128.jpg",
    },
    attendance_id: {
      type: "integer",
      nullable: true,
      description:
        "Attendance row id when one exists for the date; null if not yet marked.",
      example: 9012,
    },
    date: { type: "string", nullable: true, example: "2026-07-03" },
    droped_by_name: { type: "string", nullable: true, example: "Sarah Carter" },
    picked_by_name: { type: "string", nullable: true, example: "John Carter" },
    in_sign_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/attendance/2026-07-03/liam128/in.png",
    },
    intime: {
      type: "string",
      nullable: true,
      description: 'Check-in time ("h:mm A").',
      example: "8:05 AM",
    },
    out_sign_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/attendance/2026-07-03/liam128/out.png",
    },
    outtime: {
      type: "string",
      nullable: true,
      description: 'Check-out time ("h:mm A").',
      example: "3:15 PM",
    },
    scheduled: {
      type: "boolean",
      description:
        "Whether the student is due in on this date by their weekly days. A student who is not cannot be marked absent that day.",
      example: true,
    },
    status: {
      type: "integer",
      nullable: true,
      description:
        "0 Absent · 1 Present · 2 Half Day · 3 Late · 4 Leave. Null when not marked.",
      example: 1,
    },
  },
} as const;

/** One row in the weekend-excluded monthly summary (`MonthlyAttendanceItem`). */
const monthlyAttendanceItemSchema = {
  type: "object",
  properties: {
    kid_id: { type: "integer", example: 128 },
    name: { type: "string", nullable: true, example: "Liam Carter" },
    room: { type: "string", nullable: true, example: "Sunrise Room" },
    days_attended: { type: "integer", example: 18 },
    absent_days: { type: "integer", example: 2 },
    hours_attended: {
      type: "string",
      description: '"0 Hr" or "X Hrs Y Mins".',
      example: "126 Hrs 30 Mins",
    },
    no_sign_out: {
      type: "string",
      description:
        'No-sign-out count, or "N/A" when the student has no attendance in the range.',
      example: "1",
    },
  },
} as const;

/** One row in the absent list (`AbsentAttendanceItem`). */
const absentAttendanceItemSchema = {
  type: "object",
  properties: {
    attendance_id: {
      type: "integer",
      nullable: true,
      description: "Attendance row id of the absence a member of staff marked.",
      example: 9020,
    },
    kid_id: { type: "integer", example: 131 },
    name: { type: "string", nullable: true, example: "Emma Wilson" },
    room: { type: "string", nullable: true, example: "Sunrise Room" },
    absent_date: { type: "string", nullable: true, example: "2026-07-03" },
    absent_time: {
      type: "string",
      nullable: true,
      description: '"h:mm A".',
      example: "9:00 AM",
    },
    absent_note: {
      type: "string",
      nullable: true,
      example: "Doctor appointment.",
    },
  },
} as const;

/** One row in the teacher-attendance list (`TeacherAttendanceItem`). */
const teacherAttendanceItemSchema = {
  type: "object",
  properties: {
    attendance_id: { type: "integer", example: 7701 },
    teacher_id: { type: "integer", nullable: true, example: 17 },
    name: { type: "string", nullable: true, example: "Jane Teacher" },
    in_sign_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/attendance/2026-07-03/jane17/in.png",
    },
    intime: { type: "string", nullable: true, example: "7:50 AM" },
    out_sign_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/attendance/2026-07-03/jane17/out.png",
    },
    outtime: { type: "string", nullable: true, example: "3:50 PM" },
    date: {
      type: "string",
      nullable: true,
      description: '"MMM d, yyyy".',
      example: "Jul 3, 2026",
    },
  },
} as const;

/** A single student's day attendance (`getStudentAttendance`). */
const studentDayAttendanceSchema = {
  type: "object",
  nullable: true,
  description:
    "The attendance row for the student on the date, or `null` if not marked.",
  properties: {
    id: { type: "integer", example: 9012 },
    kid_id: { type: "integer", nullable: true, example: 128 },
    date: { type: "string", nullable: true, example: "2026-07-03" },
    status: {
      type: "integer",
      nullable: true,
      description: "0 Absent · 1 Present · 2 Half · 3 Late · 4 Leave.",
      example: 1,
    },
    intime: { type: "string", nullable: true, example: "8:05 AM" },
    outtime: { type: "string", nullable: true, example: "3:15 PM" },
    totaltime: {
      type: "string",
      nullable: true,
      description: "Total minutes as a string.",
      example: "430",
    },
    in_sign_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/attendance/2026-07-03/liam128/in.png",
    },
    out_sign_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/attendance/2026-07-03/liam128/out.png",
    },
    droped_by_name: { type: "string", nullable: true, example: "Sarah Carter" },
    picked_by_name: { type: "string", nullable: true, example: "John Carter" },
  },
} as const;

/** The staff check-in result envelope (`StaffCheckInResult`). */
const checkInResultSchema = {
  type: "object",
  properties: {
    ok: {
      type: "boolean",
      description: "Whether the check-in/out succeeded.",
      example: true,
    },
    status: { type: "string", enum: ["success", "failed"], example: "success" },
    message: { type: "string", example: "Attendance marked successfully!" },
    failure_reason: {
      type: "string",
      nullable: true,
      description:
        "Reason when `ok` is false: an expired code, a location that is not precise enough, " +
        "or being too far from the school.",
      example: null,
    },
    distance: {
      type: "integer",
      nullable: true,
      description:
        "Haversine distance (meters) from the campus geofence center.",
      example: 12,
    },
  },
} as const;

const attendanceIdParam = pathParam(
  "id",
  "Attendance row id.",
  { type: "integer" },
  9012,
);
const kidIdParam = pathParam(
  "kidId",
  "Student (kid) id.",
  { type: "integer" },
  128,
);

const markedResponseExample = {
  data: { id: 9012 },
  message: "Attendance marked successfully!",
  status: 200,
};

/**
 * Request body for the student-attendance roster (`studentAttendanceQuerySchema`) — the
 * required `date` plus the shared pagination params. `date` is required; the rest apply
 * the documented defaults.
 */
const studentListBodySchema = {
  type: "object",
  required: ["date"],
  properties: {
    date: {
      type: "string",
      format: "date",
      description: "Date to scope the roster to (YYYY-MM-DD). Required.",
      example: "2026-07-03",
    },
    ...(paginationBody.properties ?? {}),
  },
} as const;

const studentListBodyExample = {
  date: "2026-07-03",
  page: 1,
  pageSize: 20,
  search: "carter",
  sortBy: "name",
  sortDir: "asc",
};

/**
 * Request body for the monthly summary (`monthlyAttendanceQuerySchema`) — the required
 * `from`/`to` range plus the shared pagination params.
 */
const monthlyBodySchema = {
  type: "object",
  required: ["from", "to"],
  properties: {
    from: {
      type: "string",
      format: "date",
      description: "Range start date (YYYY-MM-DD). Required.",
      example: "2026-07-01",
    },
    to: {
      type: "string",
      format: "date",
      description: "Range end date (YYYY-MM-DD). Required.",
      example: "2026-07-31",
    },
    ...(paginationBody.properties ?? {}),
  },
} as const;

const monthlyBodyExample = {
  from: "2026-07-01",
  to: "2026-07-31",
  page: 1,
  pageSize: 20,
  search: "carter",
  sortBy: "name",
  sortDir: "asc",
};

/**
 * Request body for the teacher-attendance list (`teacherAttendanceQuerySchema`) — the
 * optional `date` / `teacher_id` filters plus the shared pagination params. All optional.
 */
const teacherListBodySchema = {
  type: "object",
  properties: {
    date: {
      type: "string",
      format: "date",
      description: "Filter by date (YYYY-MM-DD).",
      example: "2026-07-03",
    },
    teacher_id: {
      type: "integer",
      description: "Filter by teacher id.",
      example: 17,
    },
    ...(paginationBody.properties ?? {}),
  },
} as const;

const teacherListBodyExample = {
  date: "2026-07-03",
  teacher_id: 17,
  page: 1,
  pageSize: 20,
  sortBy: "name",
  sortDir: "asc",
};

/** Request body for a single student's day attendance (`{ date }`). */
const studentDayBodySchema = {
  type: "object",
  required: ["date"],
  properties: {
    date: {
      type: "string",
      format: "date",
      description: "Date to look up (YYYY-MM-DD). Required.",
      example: "2026-07-03",
    },
  },
} as const;

export const attendancePaths: PathsObject = {
  "/api/attendance/student-list": {
    post: {
      tags: [TAG],
      summary: "List student attendance for a date",
      description:
        "Return a server-paginated roster of students with their attendance for a single " +
        "`date` (legacy `index`). Students already marked absent for the date are excluded " +
        "(they appear on the Absent list). The required `date` plus pagination, debounced " +
        "`search` and allow-listed sorting are supplied in the JSON request body. " +
        "**Requires a Bearer token** for a school-tier account (Admin / Teacher / " +
        "School-Admin); other roles receive `403`. Non-admin teachers see only their " +
        "assigned students.",
      security: BEARER,
      requestBody: jsonBody(studentListBodySchema, {
        description:
          "Target `date` (required) plus pagination, search and sort.",
        example: studentListBodyExample,
      }),
      responses: {
        "200": ok(
          "Paginated student-attendance roster.",
          pageResultSchema(studentAttendanceItemSchema),
          {
            example: {
              data: {
                items: [
                  {
                    kid_id: 128,
                    name: "Liam Carter",
                    image_url: "/api/uploads/images/kids/128.jpg",
                    attendance_id: 9012,
                    date: "2026-07-03",
                    droped_by_name: "Sarah Carter",
                    picked_by_name: "John Carter",
                    in_sign_url:
                      "/api/uploads/attendance/2026-07-03/liam128/in.png",
                    intime: "8:05 AM",
                    out_sign_url: null,
                    outtime: null,
                    status: 1,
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

  "/api/attendance/monthly": {
    post: {
      tags: [TAG],
      summary: "Monthly attendance summary",
      description:
        "Return a server-paginated, weekend-excluded per-student summary over a date range " +
        "(`from`–`to`): days attended, absent days, hours attended, and no-sign-out count " +
        "(legacy `monthlyindex`). The required `from`/`to` range plus pagination are supplied " +
        "in the JSON request body. **Requires a Bearer token** for a school-tier account; " +
        "other roles receive `403`. Non-admin teachers are scoped to their students.",
      security: BEARER,
      requestBody: jsonBody(monthlyBodySchema, {
        description: "Date range (`from`/`to`, required) plus pagination.",
        example: monthlyBodyExample,
      }),
      responses: {
        "200": ok(
          "Paginated monthly summary.",
          pageResultSchema(monthlyAttendanceItemSchema),
          {
            example: {
              data: {
                items: [
                  {
                    kid_id: 128,
                    name: "Liam Carter",
                    room: "Sunrise Room",
                    days_attended: 18,
                    absent_days: 2,
                    hours_attended: "126 Hrs 30 Mins",
                    no_sign_out: "1",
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

  "/api/attendance/absent": {
    post: {
      tags: [TAG],
      summary: "List absent students for a date",
      description:
        "Return a server-paginated list of students explicitly marked absent (status 0) on " +
        "a `date` (legacy `absentindex`). The required `date` plus pagination are supplied in " +
        "the JSON request body. **Requires a Bearer token** for a school-tier account; other " +
        "roles receive `403`. Non-admin teachers are scoped to their students.",
      security: BEARER,
      requestBody: jsonBody(studentListBodySchema, {
        description:
          "Target `date` (required) plus pagination, search and sort.",
        example: studentListBodyExample,
      }),
      responses: {
        "200": ok(
          "Paginated absent list.",
          pageResultSchema(absentAttendanceItemSchema),
          {
            example: {
              data: {
                items: [
                  {
                    attendance_id: 9020,
                    kid_id: 131,
                    name: "Emma Wilson",
                    room: "Sunrise Room",
                    absent_date: "2026-07-03",
                    absent_time: "9:00 AM",
                    absent_note: "Doctor appointment.",
                  },
                ],
                page: 1,
                pageSize: 20,
                total: 4,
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

  "/api/attendance/teacher-list": {
    post: {
      tags: [TAG],
      summary: "List teacher attendance",
      description:
        "Return a server-paginated list of teacher attendance rows (legacy " +
        "`teacherAttendanceList`). Optional `date` and `teacher_id` filters plus pagination " +
        "are supplied in the JSON request body (all fields optional). **Requires a Bearer " +
        "token** for a school-tier account; other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(teacherListBodySchema, {
        required: false,
        description: "Optional `date` / `teacher_id` filters plus pagination.",
        example: teacherListBodyExample,
      }),
      responses: {
        "200": ok(
          "Paginated teacher-attendance list.",
          pageResultSchema(teacherAttendanceItemSchema),
          {
            example: {
              data: {
                items: [
                  {
                    attendance_id: 7701,
                    teacher_id: 17,
                    name: "Jane Teacher",
                    in_sign_url:
                      "/api/uploads/attendance/2026-07-03/jane17/in.png",
                    intime: "7:50 AM",
                    out_sign_url:
                      "/api/uploads/attendance/2026-07-03/jane17/out.png",
                    outtime: "3:50 PM",
                    date: "Jul 3, 2026",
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

  "/api/attendance/student/{kidId}": {
    post: {
      tags: [TAG],
      summary: "Get one student's day attendance",
      description:
        "Return a single student's attendance row for a `date` (legacy `getStudentAttendance`), " +
        "or `null` when the student has not been marked that day. The required `date` is " +
        "supplied in the JSON request body. **Requires a Bearer token** for a school-tier " +
        "account; other roles receive `403`.",
      security: BEARER,
      parameters: [kidIdParam],
      requestBody: jsonBody(studentDayBodySchema, {
        description: "The `date` to look up (required).",
        example: { date: "2026-07-03" },
      }),
      responses: {
        "200": ok(
          "The student's attendance for the date (or null).",
          studentDayAttendanceSchema,
          {
            example: {
              data: {
                id: 9012,
                kid_id: 128,
                date: "2026-07-03",
                status: 1,
                intime: "8:05 AM",
                outtime: "3:15 PM",
                totaltime: "430",
                in_sign_url:
                  "/api/uploads/attendance/2026-07-03/liam128/in.png",
                out_sign_url:
                  "/api/uploads/attendance/2026-07-03/liam128/out.png",
                droped_by_name: "Sarah Carter",
                picked_by_name: "John Carter",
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

  "/api/attendance/store": {
    post: {
      tags: [TAG],
      summary: "Mark student attendance",
      description:
        "Mark or update a student's attendance for a date (legacy `store`). Body is **JSON** — " +
        "signature image upload is web-only, so the JSON API persists status + in/out times + " +
        "dropped/picked-by names only. **Requires a Bearer token** for a school-tier account; " +
        "other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["student_id", "date", "status"],
          properties: {
            student_id: {
              type: "integer",
              description: "Kid id.",
              example: 128,
            },
            date: { type: "string", format: "date", example: "2026-07-03" },
            status: {
              type: "integer",
              minimum: 0,
              maximum: 4,
              description: "0 Absent · 1 Present · 2 Half · 3 Late · 4 Leave.",
              example: 1,
            },
            intime: {
              type: "string",
              nullable: true,
              description: "Check-in time.",
              example: "8:05 AM",
            },
            outtime: {
              type: "string",
              nullable: true,
              description: "Check-out time.",
              example: "3:15 PM",
            },
            droped_by_name: {
              type: "string",
              nullable: true,
              maxLength: 255,
              example: "Sarah Carter",
            },
            picked_by_name: {
              type: "string",
              nullable: true,
              maxLength: 255,
              example: "John Carter",
            },
          },
        },
        {
          example: {
            student_id: 128,
            date: "2026-07-03",
            status: 1,
            intime: "8:05 AM",
            outtime: "3:15 PM",
            droped_by_name: "Sarah Carter",
            picked_by_name: "John Carter",
          },
        },
      ),
      responses: {
        "200": ok(
          "Attendance marked — returns the attendance row id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 9012 } },
          },
          {
            message: "Attendance marked successfully!",
            example: markedResponseExample,
          },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/attendance/mark-absent": {
    post: {
      tags: [TAG],
      summary: "Mark a student absent",
      description:
        "Record a student absent for a date with an optional time and note (legacy " +
        "`markAbsent`). Body is **JSON**. **Requires a Bearer token** for a school-tier " +
        "account; other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["student_id", "date"],
          properties: {
            student_id: {
              type: "integer",
              description: "Kid id.",
              example: 131,
            },
            date: { type: "string", format: "date", example: "2026-07-03" },
            absent_time: { type: "string", nullable: true, example: "9:00 AM" },
            absent_note: {
              type: "string",
              nullable: true,
              maxLength: 1000,
              example: "Doctor appointment.",
            },
          },
        },
        {
          example: {
            student_id: 131,
            date: "2026-07-03",
            absent_time: "9:00 AM",
            absent_note: "Doctor appointment.",
          },
        },
      ),
      responses: {
        "200": ok(
          "Absence recorded — returns the attendance row id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 9020 } },
          },
          {
            message: "Attendance marked successfully!",
            example: {
              data: { id: 9020 },
              message: "Attendance marked successfully!",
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

  "/api/attendance/teacher-store": {
    post: {
      tags: [TAG],
      summary: "Mark teacher attendance",
      description:
        "Mark or update a teacher's attendance for a date (legacy `storeTeacherAttandance`). " +
        "Body is **JSON** — signature upload is web-only. **Requires a Bearer token** for a " +
        "school-tier account; other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["teacher_id", "date"],
          properties: {
            teacher_id: {
              type: "integer",
              description: "Teacher id.",
              example: 17,
            },
            date: { type: "string", format: "date", example: "2026-07-03" },
            status: {
              type: "integer",
              minimum: 0,
              maximum: 4,
              default: 1,
              description: "0 Absent · 1 Present · 2 Half · 3 Late · 4 Leave.",
              example: 1,
            },
            intime: { type: "string", nullable: true, example: "7:50 AM" },
            outtime: { type: "string", nullable: true, example: "3:50 PM" },
          },
        },
        {
          example: {
            teacher_id: 17,
            date: "2026-07-03",
            status: 1,
            intime: "7:50 AM",
            outtime: "3:50 PM",
          },
        },
      ),
      responses: {
        "200": ok(
          "Teacher attendance marked — returns the attendance row id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 7701 } },
          },
          {
            message: "Attendance marked successfully!",
            example: {
              data: { id: 7701 },
              message: "Attendance marked successfully!",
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

  "/api/attendance/check-in": {
    post: {
      tags: [TAG],
      summary: "Staff check-in/out by location",
      description:
        "A member of staff checks in (or out, if a session is already open for the day) by " +
        "location and signature, as a parent drops off and picks up — no QR code is scanned. " +
        "The service validates, in order: **(1) GPS accuracy** (≤ configured max), " +
        "**(2) geofence** (Haversine distance from campus ≤ configured radius). Each attempt " +
        "writes exactly one `attendance_logs` row, keyed on `request_id` when sent. On success " +
        "it stores the signature and marks/updates the staff member's attendance row. " +
        "**This endpoint always returns `200`** with an `{ ok, status, " +
        "message, failure_reason, distance }` envelope — poor accuracy / " +
        "out-of-range attempt is reported as `ok: false` (HTTP 200), not an HTTP error. A " +
        "malformed body still returns `422`. **Requires a Bearer token** for a school-tier " +
        "account; other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["latitude", "longitude", "accuracy"],
          properties: {
            latitude: { type: "number", format: "double", example: 26.1224 },
            longitude: { type: "number", format: "double", example: -80.1373 },
            accuracy: {
              type: "number",
              format: "double",
              description: "GPS accuracy radius in meters.",
              example: 8.5,
            },
            signature: {
              type: "string",
              description:
                "Base64 (data-URI) signature image captured at check-in/out. This or `signature_key` is required.",
              example: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA...",
            },
            signature_key: {
              type: "string",
              description:
                "Key of a signature the app already uploaded to storage, in place of `signature`.",
            },
            request_id: {
              type: "string",
              description:
                "What the app calls this press, so a retried request is answered the same way.",
            },
          },
        },
        {
          example: {
            latitude: 26.1224,
            longitude: -80.1373,
            accuracy: 8.5,
            signature: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA...",
          },
        },
      ),
      responses: {
        "200": ok(
          "Check-in processed — success or a validation failure, both HTTP 200.",
          checkInResultSchema,
          {
            message: "Attendance marked successfully!",
            example: {
              data: {
                ok: true,
                status: "success",
                message: "Attendance marked successfully!",
                failure_reason: null,
                distance: 12,
              },
              message: "Attendance marked successfully!",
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

  "/api/attendance/delete/{id}": {
    delete: {
      tags: [TAG],
      summary: "Delete an attendance record",
      description:
        "Hard-delete an attendance row (legacy `destroy`; attendance rows are hard-deleted, " +
        "not soft-deleted). **Requires a Bearer token** for a school-tier account; other " +
        "roles receive `403`.",
      security: BEARER,
      parameters: [attendanceIdParam],
      responses: {
        "200": ok(
          "Attendance deleted — returns the id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 9012 } },
          },
          {
            message: "Attendance deleted successfully!",
            example: {
              data: { id: 9012 },
              message: "Attendance deleted successfully!",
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
};
