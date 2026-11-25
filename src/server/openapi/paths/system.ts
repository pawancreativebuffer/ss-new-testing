/**
 * System endpoints — infrastructure & operations surface, not part of the product API.
 * Health/readiness probes, the uploaded-file server, the Stripe webhook receiver, and the
 * secured background-job (cron) dispatcher. These handlers do NOT use the standard
 * `{ data, message, status }` envelope: they return raw JSON, binary files, or Stripe-shaped
 * acknowledgements. Auth is per-endpoint (mostly public / custom-secret) — see each operation.
 */
import {
  ERR,
  fileResponse,
  jsonBody,
  pathParam,
  PUBLIC,
  queryParam,
  rawJson,
} from "../kit";
import type { ParameterObject, PathsObject } from "../types";

const TAG = "System";

/** The available cron job slugs (see `server/jobs/index.ts`). */
const JOB_SLUGS = [
  "queued-notifications",
  "medications",
  "events-reminders",
  "shift-overdue",
  "shift-upcoming",
  "sync-phones",
] as const;

/** `Stripe-Signature` header — required for webhook signature verification. */
const stripeSignatureHeader: ParameterObject = {
  name: "Stripe-Signature",
  in: "header",
  required: true,
  description:
    "Stripe-generated HMAC signature of the raw request body, verified against " +
    "`STRIPE_WEBHOOK_SECRET`. Set automatically by Stripe when it delivers the event.",
  schema: { type: "string" },
  example: "t=1700000000,v1=abc123def456...,v0=...",
};

/** `x-cron-secret` header — one accepted way to present the shared cron secret. */
const cronSecretHeader: ParameterObject = {
  name: "x-cron-secret",
  in: "header",
  required: false,
  description:
    "The shared `CRON_SECRET`. Alternatively send it as `Authorization: Bearer <secret>` " +
    "or as the `?secret=` query param. Exactly one form is required.",
  schema: { type: "string" },
  example: "s3cr3t-cron-token",
};

/** The JSON summary returned by a successful cron run (`JobResult`). */
const jobResultSchema = {
  type: "object",
  properties: {
    ok: { type: "boolean", example: true },
    job: { type: "string", example: "queued-notifications" },
    processed: {
      type: "integer",
      description:
        "How many records the job acted on (notifications sent, rows synced…).",
      example: 12,
    },
    details: {
      type: "object",
      nullable: true,
      description: "Optional human-readable counters for observability.",
      additionalProperties: true,
      example: { sent: 12, failed: 0 },
    },
  },
} as const;

export const systemPaths: PathsObject = {
  "/api/health": {
    get: {
      tags: [TAG],
      summary: "Liveness probe",
      description:
        "Lightweight liveness check — returns immediately without touching the database. Use " +
        "for uptime monitoring / load-balancer health checks. Returns a **raw** JSON body " +
        "(not the standard envelope). **Public** — no authentication.",
      security: PUBLIC,
      responses: {
        "200": rawJson(
          "Service is up.",
          {
            type: "object",
            properties: {
              status: { type: "string", example: "ok" },
              uptime: {
                type: "number",
                description: "Process uptime in seconds.",
                example: 3421.87,
              },
              message: { type: "string", example: "Service healthy" },
            },
          },
          { status: "ok", uptime: 3421.87, message: "Service healthy" },
        ),
      },
    },
  },

  "/api/health/db": {
    get: {
      tags: [TAG],
      summary: "Database readiness probe",
      description:
        "Verifies the Prisma client can reach the legacy MySQL/MariaDB database by running " +
        "`SELECT 1`. Always dynamic (never cached). Returns a **raw** JSON body. Responds " +
        "`200` when reachable and `503` when the query fails. **Public** — no authentication.",
      security: PUBLIC,
      responses: {
        "200": rawJson(
          "Database is reachable.",
          {
            type: "object",
            properties: {
              database: { type: "string", example: "up" },
              probe: { type: "integer", nullable: true, example: 1 },
              message: { type: "string", example: "Database reachable" },
            },
          },
          { database: "up", probe: 1, message: "Database reachable" },
        ),
        "503": rawJson(
          "Database is unreachable.",
          {
            type: "object",
            properties: {
              message: { type: "string", example: "Database unreachable" },
              status: { type: "integer", example: 503 },
            },
          },
          { message: "Can't reach database server", status: 503 },
        ),
      },
    },
  },

  "/api/uploads/{path}": {
    get: {
      tags: [TAG],
      summary: "Serve an uploaded file",
      description:
        "Streams a file previously saved by the local storage driver under `public/uploads/` " +
        "(profile photos, signed documents, résumés, generated PDFs, etc.). The `{path}` is a " +
        "**catch-all** — the storage-relative path split on `/`, e.g. `images/users/42.jpg`. " +
        "Path traversal outside the uploads root is rejected. The response `Content-Type` " +
        "**varies** by file extension (image/jpeg, image/png, application/pdf, or " +
        "`application/octet-stream` as a fallback). **Public** — no authentication.",
      security: PUBLIC,
      parameters: [
        pathParam(
          "path",
          "Storage-relative file path, as one or more `/`-separated segments " +
            "(e.g. `images/users/42.jpg`).",
          { type: "array", items: { type: "string" } },
          ["images", "users", "42.jpg"],
        ),
      ],
      responses: {
        "200": fileResponse(
          "The file contents. `Content-Type` varies with the file extension; `Cache-Control: " +
            "public, max-age=3600`.",
          "application/octet-stream",
        ),
        "404": ERR.notFound,
      },
    },
  },

  "/api/webhooks/stripe": {
    post: {
      tags: [TAG],
      summary: "Stripe webhook receiver",
      description:
        "Receives Stripe events and finalizes paid Checkout Sessions (donations and summer-camp " +
        "registrations), idempotently with the client return page. Called **by Stripe, not by " +
        "app clients**. The **raw** request body is the Stripe event JSON and must be verified " +
        "against `STRIPE_WEBHOOK_SECRET` using the `Stripe-Signature` header. Handles " +
        "`checkout.session.completed`, routing to the donation/camp finalizer by " +
        "`session.metadata.kind`. **Public** endpoint, but authenticated by the signature header. " +
        "If payments are not configured the request is acknowledged (no retry).",
      security: PUBLIC,
      parameters: [stripeSignatureHeader],
      requestBody: jsonBody(
        {
          type: "object",
          description: "Raw Stripe Event object (delivered by Stripe).",
          properties: {
            id: { type: "string", example: "evt_1PabcXYZ" },
            type: { type: "string", example: "checkout.session.completed" },
            data: {
              type: "object",
              properties: {
                object: {
                  type: "object",
                  properties: {
                    id: { type: "string", example: "cs_test_a1b2c3" },
                    metadata: {
                      type: "object",
                      additionalProperties: { type: "string" },
                      example: { kind: "donation" },
                    },
                  },
                },
              },
            },
          },
        },
        {
          description: "The raw Stripe event payload.",
          example: {
            id: "evt_1PabcXYZ",
            type: "checkout.session.completed",
            data: {
              object: { id: "cs_test_a1b2c3", metadata: { kind: "donation" } },
            },
          },
        },
      ),
      responses: {
        "200": rawJson(
          "Event acknowledged (verified and processed, or payments not configured).",
          {
            type: "object",
            properties: {
              received: { type: "boolean", example: true },
              configured: { type: "boolean", example: false },
            },
          },
          { received: true },
        ),
        "400": {
          description:
            "Missing or invalid `Stripe-Signature` (signature verification failed).",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  error: { type: "string", example: "Missing signature." },
                },
              },
              example: {
                error:
                  "No signatures found matching the expected signature for payload.",
              },
            },
          },
        },
        "500": {
          description:
            "Handler error while finalizing — returned so Stripe retries (idempotent).",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  error: { type: "string", example: "Handler error." },
                },
              },
              example: { error: "Handler error." },
            },
          },
        },
      },
    },
  },

  "/api/cron/{job}": {
    parameters: [
      pathParam(
        "job",
        `Job slug to run. One of: ${JOB_SLUGS.map((s) => `\`${s}\``).join(", ")}.`,
        { type: "string", enum: [...JOB_SLUGS] },
        "queued-notifications",
      ),
    ],
    post: {
      tags: [TAG],
      summary: "Run a background job (cron)",
      description:
        "Dispatches a background job by slug — the Next.js replacement for the Laravel " +
        "scheduler. An external scheduler (system cron, Vercel Cron, GitHub Actions…) hits this " +
        "endpoint on the job's cadence. **Secured by the shared `CRON_SECRET`**, presented as " +
        "`Authorization: Bearer <secret>`, the `x-cron-secret` header, or the `?secret=` query " +
        "param. If `CRON_SECRET` is unset the endpoint refuses to run (`503`), so jobs are never " +
        "publicly triggerable. Available slugs: `queued-notifications` (drain notification " +
        "queue), `medications` (medication reminders), `events-reminders` (calendar special-day " +
        "reminders), `shift-overdue`, `shift-upcoming`, `sync-phones`. Returns a JSON run summary.",
      security: PUBLIC,
      parameters: [
        cronSecretHeader,
        queryParam(
          "secret",
          "The shared `CRON_SECRET` (alternative to the header).",
          { type: "string" },
        ),
      ],
      responses: {
        "200": rawJson("Job ran — returns the run summary.", jobResultSchema, {
          ok: true,
          job: "queued-notifications",
          processed: 12,
          details: { sent: 12, failed: 0 },
        }),
        "401": ERR.unauthorized,
        "404": {
          description: "Unknown job slug — lists the available slugs.",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  error: { type: "string", example: "Unknown job 'foo'." },
                  available: {
                    type: "array",
                    items: { type: "string" },
                    example: [...JOB_SLUGS],
                  },
                },
              },
              example: {
                error: "Unknown job 'foo'.",
                available: [...JOB_SLUGS],
              },
            },
          },
        },
        "503": {
          description: "Background jobs not configured (`CRON_SECRET` unset).",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: { error: { type: "string" } },
              },
              example: {
                error: "Background jobs are not configured (set CRON_SECRET).",
              },
            },
          },
        },
        "500": {
          description: "The job runner threw.",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  ok: { type: "boolean", example: false },
                  job: { type: "string", example: "queued-notifications" },
                  error: { type: "string", example: "Job failed." },
                },
              },
              example: {
                ok: false,
                job: "queued-notifications",
                error: "Job failed.",
              },
            },
          },
        },
      },
    },
    get: {
      tags: [TAG],
      summary: "Run a background job (cron, GET)",
      description:
        "Identical to `POST /api/cron/{job}` — accepted so simple schedulers can trigger a job " +
        "with a plain GET URL (e.g. `?secret=<CRON_SECRET>`). Same secret requirement, slugs, " +
        "and responses as the POST variant. **Secured by `CRON_SECRET`.**",
      security: PUBLIC,
      parameters: [
        cronSecretHeader,
        queryParam(
          "secret",
          "The shared `CRON_SECRET` (alternative to the header).",
          { type: "string" },
        ),
      ],
      responses: {
        "200": rawJson("Job ran — returns the run summary.", jobResultSchema, {
          ok: true,
          job: "sync-phones",
          processed: 3,
          details: { updated: 3 },
        }),
        "401": ERR.unauthorized,
        "404": {
          description: "Unknown job slug — lists the available slugs.",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  error: { type: "string", example: "Unknown job 'foo'." },
                  available: {
                    type: "array",
                    items: { type: "string" },
                    example: [...JOB_SLUGS],
                  },
                },
              },
              example: {
                error: "Unknown job 'foo'.",
                available: [...JOB_SLUGS],
              },
            },
          },
        },
        "503": {
          description: "Background jobs not configured (`CRON_SECRET` unset).",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: { error: { type: "string" } },
              },
              example: {
                error: "Background jobs are not configured (set CRON_SECRET).",
              },
            },
          },
        },
        "500": {
          description: "The job runner threw.",
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  ok: { type: "boolean", example: false },
                  job: { type: "string", example: "sync-phones" },
                  error: { type: "string", example: "Job failed." },
                },
              },
              example: { ok: false, job: "sync-phones", error: "Job failed." },
            },
          },
        },
      },
    },
  },
};
