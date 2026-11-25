/**
 * Incidents endpoints (`/api/incidents/*`). Injury reports for one or more students with a
 * **multi-party e-signature workflow** (admin approve / decline, teacher sign) and a
 * downloadable PDF report. Ports the legacy `Api\IncidentController` (PHASE_5_PLAN §5b).
 *
 * Auth: every operation requires a **Bearer token**. `GET /api/incidents` is readable by
 * Admin / Teacher / School-Admin / Parent (role-scoped results); all mutations plus
 * `incident-detail` / `delete` are `schoolAdminOnly` (Admin / Teacher / School-Admin) and
 * return `403` for other roles. The PDF `download` accepts a Bearer token **or** the web
 * session cookie (the browser `<a download>` link cannot send a Bearer header).
 *
 * `status`: 0 = Pending · 1 = Approved · 2 = Rejected.
 */
import {
  BEARER,
  BEARER_OR_COOKIE,
  created,
  ERR,
  fileResponse,
  formBody,
  jsonBody,
  ok,
  paginationBody,
  pathParam,
} from "../kit";
import type { PathsObject } from "../types";

const TAG = "Incidents";

/** One row in the incidents list (`IncidentListItem`). */
const incidentListItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 88 },
    nature_of_injury: {
      type: "string",
      example: "Minor abrasion on left knee",
    },
    teacher_id: { type: "integer", example: 17 },
    teacher_name: { type: "string", nullable: true, example: "Jane Teacher" },
    first_aid_administered: {
      type: "string",
      nullable: true,
      example: "Cleaned with antiseptic and applied a bandage",
    },
    incident_date: { type: "string", nullable: true, example: "2024-05-10" },
    incident_time: {
      type: "string",
      nullable: true,
      description: "Raw `HH:mm:ss` time string.",
      example: "10:35:00",
    },
    status: {
      type: "integer",
      description: "0 Pending · 1 Approved · 2 Rejected.",
      example: 0,
    },
    status_label: { type: "string", example: "Pending" },
  },
} as const;

/** Full incident detail (`IncidentDetail`) — includes every party's signature refs. */
const incidentDetailSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 88 },
    teacher_id: { type: "integer", example: 17 },
    teacher_name: { type: "string", nullable: true, example: "Jane Teacher" },
    nature_of_injury: {
      type: "string",
      example: "Minor abrasion on left knee",
    },
    first_aid_administered: {
      type: "string",
      nullable: true,
      example: "Cleaned with antiseptic and applied a bandage",
    },
    parent_notified: {
      type: "string",
      nullable: true,
      example: "Called mother at 10:45 AM",
    },
    incident_date: { type: "string", nullable: true, example: "2024-05-10" },
    incident_time: { type: "string", nullable: true, example: "10:35:00" },
    note: {
      type: "string",
      nullable: true,
      example: "Child slipped on the playground.",
    },
    staff_only: { type: "boolean", example: false },
    incident_pic: {
      type: "string",
      nullable: true,
      example: "storage/images/incidents/88.jpg",
    },
    incident_pic_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/images/incidents/88.jpg",
    },
    sign_url: {
      type: "string",
      nullable: true,
      description: "Most-recent signature file (legacy `sign_url`).",
      example: "storage/images/incidents/signs/88-admin.png",
    },
    admin_sign_file: {
      type: "string",
      nullable: true,
      example: "storage/images/incidents/signs/88-admin.png",
    },
    admin_sign_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/images/incidents/signs/88-admin.png",
    },
    teacher_sign_file: { type: "string", nullable: true, example: null },
    teacher_sign_url: { type: "string", nullable: true, example: null },
    parent_sign_file: { type: "string", nullable: true, example: null },
    parent_sign_url: { type: "string", nullable: true, example: null },
    status: {
      type: "integer",
      description: "0 Pending · 1 Approved · 2 Rejected.",
      example: 1,
    },
    status_label: { type: "string", example: "Approved" },
    rejection_reason: { type: "string", nullable: true, example: null },
    students: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "integer", example: 128 },
          name: { type: "string", nullable: true, example: "Sam Student" },
        },
      },
    },
    student_ids: { type: "array", items: { type: "integer" }, example: [128] },
    created_at: {
      type: "string",
      format: "date-time",
      nullable: true,
      example: "2024-05-10T14:35:00.000Z",
    },
    updated_at: {
      type: "string",
      format: "date-time",
      nullable: true,
      example: "2024-05-10T15:02:00.000Z",
    },
  },
} as const;

const incidentDetailExample = {
  id: 88,
  teacher_id: 17,
  teacher_name: "Jane Teacher",
  nature_of_injury: "Minor abrasion on left knee",
  first_aid_administered: "Cleaned with antiseptic and applied a bandage",
  parent_notified: "Called mother at 10:45 AM",
  incident_date: "2024-05-10",
  incident_time: "10:35:00",
  note: "Child slipped on the playground.",
  staff_only: false,
  incident_pic: "storage/images/incidents/88.jpg",
  incident_pic_url: "/api/uploads/images/incidents/88.jpg",
  sign_url: "storage/images/incidents/signs/88-admin.png",
  admin_sign_file: "storage/images/incidents/signs/88-admin.png",
  admin_sign_url: "/api/uploads/images/incidents/signs/88-admin.png",
  teacher_sign_file: null,
  teacher_sign_url: null,
  parent_sign_file: null,
  parent_sign_url: null,
  status: 1,
  status_label: "Approved",
  rejection_reason: null,
  students: [{ id: 128, name: "Sam Student" }],
  student_ids: [128],
  created_at: "2024-05-10T14:35:00.000Z",
  updated_at: "2024-05-10T15:02:00.000Z",
};

/** Shared create/update form fields (`incidentCreateSchema` / `incidentUpdateSchema`). */
const incidentFormProps = {
  student_id: {
    type: "array",
    items: { type: "integer" },
    description:
      "Student ids the incident applies to. Send as repeated `student_id[]` fields or a JSON array string. **Required on create.**",
    example: [128],
  },
  teacher_id: {
    type: "integer",
    nullable: true,
    description:
      "Reporting teacher id. **Required on the API** regardless of role; over the web a teacher may omit it (resolved from their own account).",
    example: 17,
  },
  nature_of_injury: { type: "string", example: "Minor abrasion on left knee" },
  first_aid_administered: {
    type: "string",
    nullable: true,
    maxLength: 255,
    example: "Cleaned with antiseptic and applied a bandage",
  },
  parent_notified: {
    type: "string",
    nullable: true,
    maxLength: 255,
    example: "Called mother at 10:45 AM",
  },
  incident_date: { type: "string", example: "2024-05-10" },
  incident_time: { type: "string", example: "10:35" },
  note: {
    type: "string",
    nullable: true,
    maxLength: 255,
    example: "Child slipped on the playground.",
  },
  staff_only: {
    type: "boolean",
    default: false,
    description:
      "When true the incident is staff-internal (no parent notification).",
    example: false,
  },
  incident_pic: {
    type: "string",
    format: "binary",
    description: "Optional incident photo (png/jpg/jpeg).",
  },
  teacher_sign_file: {
    type: "string",
    format: "binary",
    description:
      "Optional teacher signature image captured at creation (png/jpg/jpeg).",
  },
} as const;

/**
 * Request body for the incidents list (`incidentApiListQuerySchema`) — the shared
 * pagination params plus the legacy `start_date` / `end_date` / `student_id` filters.
 * All fields optional.
 */
const listBodySchema = {
  type: "object",
  properties: {
    ...(paginationBody.properties ?? {}),
    start_date: {
      type: "string",
      format: "date",
      description: "Filter incidents on or after this date (YYYY-MM-DD).",
      example: "2024-05-01",
    },
    end_date: {
      type: "string",
      format: "date",
      description: "Filter incidents on or before this date (YYYY-MM-DD).",
      example: "2024-05-31",
    },
    student_id: {
      type: "integer",
      description: "Filter to incidents involving one student.",
      example: 128,
    },
    status: {
      type: "integer",
      enum: [0, 1, 2],
      description:
        "Filter by standing — `0` pending, `1` approved, `2` rejected. " +
        "Applies to a Teacher too, within what they may see; ignored for " +
        "Parents, who only ever see approved reports.",
      example: 1,
    },
  },
} as const;

const listBodyExample = {
  page: 1,
  pageSize: 20,
  search: "abrasion",
  start_date: "2024-05-01",
  end_date: "2024-05-31",
  student_id: 128,
};

const incidentIdParam = pathParam(
  "id",
  "Incident id.",
  { type: "integer" },
  88,
);

export const incidentsPaths: PathsObject = {
  "/api/incidents/list": {
    post: {
      tags: [TAG],
      summary: "List incidents",
      description:
        "Return incidents (mirrors legacy `Api\\IncidentController` list). Results are " +
        "**role-scoped**: Teachers see approved incidents for students in their rooms " +
        "plus every report they filed themselves or are named on as staff present, " +
        "whatever its standing; " +
        "Parents see approved incidents for their own children, and Admin / School-Admin " +
        "see all. The JSON request body carries `search` (matches `nature_of_injury`) plus " +
        "the `start_date` / `end_date` / `student_id` / `status` filters and pagination " +
        "(all optional). " +
        "**Requires a Bearer token** for an Admin / Teacher / School-Admin / Parent account; " +
        "other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(listBodySchema, {
        required: false,
        description:
          "Pagination plus the optional `start_date` / `end_date` / `student_id` / `status` filters.",
        example: listBodyExample,
      }),
      responses: {
        "200": ok(
          "Incident list (plain array — not paginated).",
          { type: "array", items: incidentListItemSchema },
          {
            example: {
              data: [
                {
                  id: 88,
                  nature_of_injury: "Minor abrasion on left knee",
                  teacher_id: 17,
                  teacher_name: "Jane Teacher",
                  first_aid_administered:
                    "Cleaned with antiseptic and applied a bandage",
                  incident_date: "2024-05-10",
                  incident_time: "10:35:00",
                  status: 0,
                  status_label: "Pending",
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

  "/api/incidents": {
    post: {
      tags: [TAG],
      summary: "Report a new incident",
      description:
        "Create an incident for one or more students (mirrors legacy `store`). Body is " +
        "**`multipart/form-data`** (carries the optional `incident_pic` photo and " +
        "`teacher_sign_file` signature). On the API `teacher_id` is **required**. " +
        "**Requires a Bearer token** for an Admin / Teacher / School-Admin account " +
        "(`schoolAdminOnly`); other roles receive `403`.",
      security: BEARER,
      requestBody: formBody(
        {
          type: "object",
          required: [
            "student_id",
            "teacher_id",
            "nature_of_injury",
            "incident_date",
            "incident_time",
          ],
          properties: incidentFormProps,
        },
        { description: "Incident fields plus optional photo/signature files." },
      ),
      responses: {
        "201": created(
          "Incident reported — returns the new incident id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 89 } },
          },
          {
            message: "New Incident Reported",
            example: {
              data: { id: 89 },
              message: "New Incident Reported",
              status: 201,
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

  "/api/incidents/incident-detail/{id}": {
    get: {
      tags: [TAG],
      summary: "Get incident detail",
      description:
        "Return one incident with its students, reporting teacher, and every party's " +
        "signature file/URL (mirrors legacy `incidentDetail`). **Scoped like the list**: " +
        "Admin / School-Admin read any report, a Teacher one they are named on or an " +
        "approved report about a child in their rooms, a Parent an approved report about " +
        "their own child. Anything else is `403`.",
      security: BEARER,
      parameters: [incidentIdParam],
      responses: {
        "200": ok("The incident.", incidentDetailSchema, {
          example: { data: incidentDetailExample, message: "OK", status: 200 },
        }),
        "400": ERR.badRequest,
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },

  "/api/incidents/update": {
    post: {
      tags: [TAG],
      summary: "Update an incident",
      description:
        "Update an incident (mirrors legacy `update`). Body is **`multipart/form-data`** " +
        "and may carry the incident photo plus admin/parent/teacher signature files. " +
        "`id` is required; `student_id` is synced only when present. Setting `status=2` " +
        "(Rejected) **requires** `rejection_reason` (enforced with `422`) and is the office's " +
        "to send — `status`, `rejection_reason` and the admin signature are refused with " +
        "`403` for anybody else, as is a report the caller may not edit (the office may " +
        "edit any; a teacher one that names them or belongs to their own rooms). " +
        "**Requires a Bearer token** for an Admin / Teacher / School-Admin account; " +
        "other roles receive `403`.",
      security: BEARER,
      requestBody: formBody(
        {
          type: "object",
          required: ["id"],
          properties: {
            id: {
              type: "integer",
              description: "Incident id to update.",
              example: 88,
            },
            ...incidentFormProps,
            admin_sign_file: {
              type: "string",
              format: "binary",
              description: "Optional admin signature image (png/jpg/jpeg).",
            },
            parent_sign_file: {
              type: "string",
              format: "binary",
              description: "Optional parent signature image (png/jpg/jpeg).",
            },
            status: {
              type: "integer",
              description: "0 Pending · 1 Approved · 2 Rejected.",
              example: 1,
            },
            rejection_reason: {
              type: "string",
              nullable: true,
              maxLength: 255,
              description: "Required when `status=2`.",
              example: null,
            },
          },
        },
        {
          description:
            "Incident fields to update plus optional photo/signature files.",
        },
      ),
      responses: {
        "200": ok(
          "Incident updated.",
          { type: "object", nullable: true, example: null },
          {
            message: "Incident Updated",
            example: { data: null, message: "Incident Updated", status: 200 },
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

  "/api/incidents/approve-request": {
    post: {
      tags: [TAG],
      summary: "Approve an incident (with signature)",
      description:
        "Approve an incident report (mirrors legacy `approveRequest`). Body is " +
        "**`multipart/form-data`** with `incident_id` and an `approval_signature` image " +
        "(png/jpg/jpeg, max 2 MB). Stores the signature, sets the admin signature + " +
        "`sign_url`, and flips `status` to 1 (Approved). **Requires a Bearer token** for " +
        "an Admin / Teacher / School-Admin account; other roles receive `403`.",
      security: BEARER,
      requestBody: formBody({
        type: "object",
        required: ["incident_id", "approval_signature"],
        properties: {
          incident_id: { type: "integer", example: 88 },
          approval_signature: {
            type: "string",
            format: "binary",
            description: "Admin signature image (png/jpg/jpeg, max 2 MB).",
          },
        },
      }),
      responses: {
        "200": ok(
          "Incident approved.",
          { type: "object", nullable: true, example: null },
          {
            message: "Incident Reported",
            example: { data: null, message: "Incident Reported", status: 200 },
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

  "/api/incidents/decline-request": {
    post: {
      tags: [TAG],
      summary: "Decline an incident (with reason)",
      description:
        "Reject an incident report (mirrors legacy `declineRequest`). Accepts JSON or " +
        "form-data with `incident_id` and a required `rejection_reason` (max 255). Sets " +
        "`status` to 2 (Rejected) and stores the reason. **Requires a Bearer token** for " +
        "an Admin / Teacher / School-Admin account; other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["incident_id", "rejection_reason"],
          properties: {
            incident_id: { type: "integer", example: 88 },
            rejection_reason: {
              type: "string",
              maxLength: 255,
              example: "Report is missing the parent-notification details.",
            },
          },
        },
        {
          example: {
            incident_id: 88,
            rejection_reason:
              "Report is missing the parent-notification details.",
          },
        },
      ),
      responses: {
        "200": ok(
          "Incident declined.",
          { type: "object", nullable: true, example: null },
          {
            message: "Incident declined successfully",
            example: {
              data: null,
              message: "Incident declined successfully",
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

  "/api/incidents/teacher-sign": {
    post: {
      tags: [TAG],
      summary: "Store a teacher signature",
      description:
        "Attach the reporting teacher's e-signature to an incident (mirrors legacy " +
        "`teacherSign`). Body is **`multipart/form-data`** with `incident_id` and a " +
        "`teacher_sign_file` image (png/jpg/jpeg, max 2 MB). Does not change `status` and " +
        "sends no notification. The staff line belongs to the teacher the report names, or to " +
        "a teacher of the child's own rooms; anybody else receives `403`. " +
        "**Requires a Bearer token** for an Admin / Teacher / " +
        "School-Admin account; other roles receive `403`.",
      security: BEARER,
      requestBody: formBody({
        type: "object",
        required: ["incident_id", "teacher_sign_file"],
        properties: {
          incident_id: { type: "integer", example: 88 },
          teacher_sign_file: {
            type: "string",
            format: "binary",
            description: "Teacher signature image (png/jpg/jpeg, max 2 MB).",
          },
        },
      }),
      responses: {
        "200": ok(
          "Signature saved.",
          { type: "object", nullable: true, example: null },
          {
            message: "Signature saved successfully",
            example: {
              data: null,
              message: "Signature saved successfully",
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

  "/api/incidents/delete/{id}": {
    get: {
      tags: [TAG],
      summary: "Delete an incident",
      description:
        "Soft-delete an incident and cascade to `incident_students` (mirrors legacy " +
        "`delete`). Uses the **GET** method for legacy parity. **Requires a Bearer token** " +
        "for an Admin / Teacher / School-Admin account; other roles receive `403`. The " +
        "report has to be theirs to touch: the office removes any, and a teacher one that " +
        "names them or is about a child in their own rooms — otherwise `403`.",
      security: BEARER,
      parameters: [incidentIdParam],
      responses: {
        "200": ok(
          "Incident deleted.",
          { type: "object", nullable: true, example: null },
          {
            message: "Incident deleted successfully",
            example: {
              data: null,
              message: "Incident deleted successfully",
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

  "/api/incidents/download/{id}": {
    get: {
      tags: [TAG],
      summary: "Download the incident report PDF",
      description:
        "Generate and stream the incident report as a PDF (`exportIncidentReport.pdf`; " +
        "mirrors legacy `downloadIncidentPdf`). Accepts **either a Bearer token or the web " +
        "session cookie** so the portal's `<a download>` link works. The account must be in " +
        "the school portal tier (Admin / Teacher / School-Admin); otherwise `401`.",
      security: BEARER_OR_COOKIE,
      parameters: [incidentIdParam],
      responses: {
        "200": fileResponse("The incident report PDF."),
        "400": ERR.badRequest,
        "401": ERR.unauthorized,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },
};
