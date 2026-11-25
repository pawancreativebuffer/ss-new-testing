/**
 * Public Jobs / Vacancies endpoints (`/api/all-job-list`, `/api/job-detail/{id}`,
 * `/api/apply-job`, `/api/uploadResume`) plus the Fundraising donation-invoice download
 * (`/api/fundraising/website-donations/{id}/invoice`).
 *
 * The four job endpoints are the **public storefront** job board + application flow
 * (allow-listed in `src/proxy.ts`) — no authentication. Applying is a two-step flow: upload
 * the résumé (`multipart`) to get a stored filename, then submit the JSON application carrying
 * that filename. The invoice download is authenticated (session cookie or Bearer, school tier).
 */
import {
  BEARER_OR_COOKIE,
  ERR,
  fileResponse,
  formBody,
  jsonBody,
  ok,
  pathParam,
  PUBLIC,
} from "../kit";
import type { PathsObject } from "../types";

const JOBS_TAG = "Jobs";
const FUNDRAISING_TAG = "Fundraising";

/** A public job posting (`VacancyDetail`). */
const vacancyDetailSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 4 },
    title: { type: "string", nullable: true, example: "Lead ABA Teacher" },
    location: {
      type: "string",
      nullable: true,
      example: "Fort Lauderdale, FL",
    },
    contract: { type: "string", nullable: true, example: "Full-time" },
    schedule_info: {
      type: "string",
      nullable: true,
      example: "Mon–Fri, 8am–4pm",
    },
    pay_info: {
      type: "string",
      nullable: true,
      example: "$45,000–$55,000 / year",
    },
    expected_hours_info: {
      type: "string",
      nullable: true,
      example: "40 hours per week",
    },
    description: {
      type: "string",
      nullable: true,
      example:
        "Deliver 1:1 and small-group instruction for students on the autism spectrum.",
    },
    status: {
      type: "integer",
      description: "1 Active/Open · 0 Closed.",
      example: 1,
    },
    created_at: {
      type: "string",
      format: "date-time",
      nullable: true,
      example: "2024-03-01T12:00:00.000Z",
    },
    updated_at: {
      type: "string",
      format: "date-time",
      nullable: true,
      example: "2024-05-10T09:30:00.000Z",
    },
  },
} as const;

const vacancyDetailExample = {
  id: 4,
  title: "Lead ABA Teacher",
  location: "Fort Lauderdale, FL",
  contract: "Full-time",
  schedule_info: "Mon–Fri, 8am–4pm",
  pay_info: "$45,000–$55,000 / year",
  expected_hours_info: "40 hours per week",
  description:
    "Deliver 1:1 and small-group instruction for students on the autism spectrum.",
  status: 1,
  created_at: "2024-03-01T12:00:00.000Z",
  updated_at: "2024-05-10T09:30:00.000Z",
};

const jobIdParam = pathParam(
  "id",
  "Vacancy (job posting) id.",
  { type: "integer" },
  4,
);

export const jobsPaths: PathsObject = {
  "/api/all-job-list": {
    get: {
      tags: [JOBS_TAG],
      summary: "List open positions",
      description:
        "Return every active job posting for the public job board (mirrors legacy " +
        "`allJobList`). **Public** — no token required.",
      security: PUBLIC,
      responses: {
        "200": ok(
          "All active job postings.",
          { type: "array", items: vacancyDetailSchema },
          {
            example: {
              data: [
                vacancyDetailExample,
                {
                  id: 5,
                  title: "Speech-Language Pathologist",
                  location: "Fort Lauderdale, FL",
                  contract: "Part-time",
                  schedule_info: "Tue & Thu",
                  pay_info: "$60 / hour",
                  expected_hours_info: "16 hours per week",
                  description:
                    "Provide speech therapy services and progress reporting.",
                  status: 1,
                  created_at: "2024-04-15T12:00:00.000Z",
                  updated_at: "2024-04-15T12:00:00.000Z",
                },
              ],
              message: "OK",
              status: 200,
            },
          },
        ),
        "500": ERR.serverError,
      },
    },
  },

  "/api/job-detail/{id}": {
    get: {
      tags: [JOBS_TAG],
      summary: "Get a job posting",
      description:
        "Return one job posting by id for the public job-detail page (mirrors legacy " +
        "`VacancyController@show`). **Public** — no token required.",
      security: PUBLIC,
      parameters: [jobIdParam],
      responses: {
        "200": ok("The job posting.", vacancyDetailSchema, {
          message: "Job details.",
          example: {
            data: vacancyDetailExample,
            message: "Job details.",
            status: 200,
          },
        }),
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },

  "/api/apply-job": {
    post: {
      tags: [JOBS_TAG],
      summary: "Apply for a job",
      description:
        "Submit a public job application (mirrors legacy `Api\\VacancyController@applyJob`): " +
        "creates a candidate record and emails the hiring inbox. **JSON body** — the résumé " +
        "travels as a pre-uploaded filename in `resume` (first upload the file via " +
        "`POST /api/uploadResume`, then pass the returned path here). **Public** — no token required.",
      security: PUBLIC,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["name", "email", "position"],
          properties: {
            name: { type: "string", minLength: 1, example: "Alex Rivera" },
            email: {
              type: "string",
              format: "email",
              example: "alex.rivera@example.com",
            },
            phone: {
              type: "string",
              nullable: true,
              maxLength: 50,
              example: "3055559876",
            },
            position: {
              type: "string",
              minLength: 1,
              example: "Lead ABA Teacher",
            },
            job_id: {
              type: "integer",
              nullable: true,
              description:
                "The applied-to vacancy id (omit for a general application).",
              example: 4,
            },
            tell_us_about_experience: {
              type: "string",
              nullable: true,
              maxLength: 5000,
              example:
                "5 years of 1:1 ABA instruction in a special-needs setting.",
            },
            resume: {
              type: "string",
              nullable: true,
              maxLength: 255,
              description:
                "Stored résumé path returned by `POST /api/uploadResume`.",
              example: "resumes/2024/alex-rivera-cv.pdf",
            },
          },
        },
        {
          example: {
            name: "Alex Rivera",
            email: "alex.rivera@example.com",
            phone: "3055559876",
            position: "Lead ABA Teacher",
            job_id: 4,
            tell_us_about_experience:
              "5 years of 1:1 ABA instruction in a special-needs setting.",
            resume: "resumes/2024/alex-rivera-cv.pdf",
          },
        },
      ),
      responses: {
        "200": ok(
          "Application received — returns the new candidate id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 36 } },
          },
          {
            message: "Candidate created successfully",
            example: {
              data: { id: 36 },
              message: "Candidate created successfully",
              status: 200,
            },
          },
        ),
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/uploadResume": {
    post: {
      tags: [JOBS_TAG],
      summary: "Upload a résumé",
      description:
        "Upload a résumé file (mirrors legacy `VacancyController@uploadResume`) and receive its " +
        "stored relative path, to be passed as `resume` in the subsequent `POST /api/apply-job` " +
        "call. **Multipart** with a single `resume` file part. **Public** — no token required.",
      security: PUBLIC,
      requestBody: formBody(
        {
          type: "object",
          required: ["resume"],
          properties: {
            resume: {
              type: "string",
              format: "binary",
              description: "The résumé file (e.g. PDF or Word document).",
            },
          },
        },
        { description: "The résumé file part." },
      ),
      responses: {
        "200": ok(
          "Résumé stored — returns the relative path.",
          { type: "string", example: "resumes/2024/alex-rivera-cv.pdf" },
          {
            message: "Résumé uploaded successfully.",
            example: {
              data: "resumes/2024/alex-rivera-cv.pdf",
              message: "Résumé uploaded successfully.",
              status: 200,
            },
          },
        ),
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/fundraising/website-donations/{id}/invoice": {
    get: {
      tags: [FUNDRAISING_TAG],
      summary: "Download a donation invoice (PDF)",
      description:
        "Stream the donation invoice PDF (mirrors legacy `FundraisingController@downloadinvoicePdf` → " +
        "`downloadInvoice.pdf`). Accepts **either** a web session cookie (the portal Download link) " +
        "**or** a Bearer token, since a browser `<a download>` cannot send an Authorization header. " +
        "The account must be in the school tier (Admin / Teacher / School-Admin); otherwise `401`.",
      security: BEARER_OR_COOKIE,
      parameters: [pathParam("id", "Donation id.", { type: "integer" }, 128)],
      responses: {
        "200": fileResponse(
          "The donation invoice as a PDF attachment (`downloadInvoice.pdf`).",
        ),
        "400": ERR.badRequest,
        "401": ERR.unauthorized,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },
};
