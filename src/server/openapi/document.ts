/**
 * Assembles the full OpenAPI 3.0.3 document served at `GET /api/docs`.
 *
 * The document is hand-authored (per-module path files under `paths/`) so every
 * endpoint carries a rich summary/description, request schema with examples, auth
 * requirements, and example success + error responses — the reference the mobile
 * team integrates against. It is valid OpenAPI 3.0.3 and imports into Postman as-is.
 *
 * This module is pure data (no runtime/business logic) and is safe to import from a
 * route handler. Base URL comes from `NEXT_PUBLIC_APP_URL`.
 */
import { env } from "@/config/env";

import { responses, schemas, securitySchemes } from "./components";
import { allPaths } from "./paths";
import { tags } from "./tags";
import type { HttpMethod, OpenApiDocument, PathsObject } from "./types";

const APP_VERSION = "3.5.6"; // legacy `config/constants.php` APP_VERSION

const HTTP_METHODS: HttpMethod[] = [
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "head",
  "options",
];

/**
 * Give every operation a stable `operationId` derived from its method + path
 * (e.g. `getApiStudentsShowById`). Postman uses it to name each request, and it
 * satisfies the OpenAPI best-practice linters. Operations that already declare one
 * are left untouched.
 */
function withOperationIds(paths: PathsObject): PathsObject {
  for (const [route, item] of Object.entries(paths)) {
    for (const method of HTTP_METHODS) {
      const op = item[method];
      if (!op || op.operationId) continue;
      const slug = route
        .replace(/^\//, "")
        .replace(/\{([^}]+)\}/g, "by-$1")
        .split(/[/-]/)
        .filter(Boolean)
        .map((seg, i) =>
          i === 0 ? seg : seg.charAt(0).toUpperCase() + seg.slice(1),
        )
        .join("");
      op.operationId = `${method}${slug.charAt(0).toUpperCase()}${slug.slice(1)}`;
    }
  }
  return paths;
}

export function buildOpenApiDocument(): OpenApiDocument {
  const baseUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");

  return {
    openapi: "3.0.3",
    info: {
      title: "Super School API",
      version: APP_VERSION,
      description: [
        "Complete REST API reference for the **Super School** platform (school",
        "management + fundraising). This is the primary integration reference for the",
        "mobile apps (Teacher / Parent / Student).",
        "",
        "### Response envelope",
        "Every JSON endpoint returns the same envelope:",
        "```json",
        '{ "data": <payload|null>, "message": "OK", "status": 200 }',
        "```",
        "- `data` — the payload on success, `null` on error.",
        "- `message` — a human-readable message.",
        "- `status` — mirrors the HTTP status code (kept in the body for mobile parity).",
        '- `errors` — present only on `422` validation failures: `{ field: ["message", …] }`.',
        "",
        "### Authentication",
        "Mobile clients authenticate with a **Bearer access token**:",
        "`Authorization: Bearer <access_token>` — obtained from `POST /api/auth/login`",
        "or the OTP verify endpoint. Endpoints marked with a padlock require it; public",
        "endpoints (login, OTP, password reset, public job listings, Stripe webhook) do not.",
        "",
        "### Roles",
        "`role` is an integer: **1** Admin · **2** Teacher · **3** Kid · **4** Frontend User ·",
        "**5** School Admin · **6** Fundraising · **7** Parent. Most portal/mobile endpoints",
        "require a school-portal role (1/2/5).",
      ].join("\n"),
      contact: { name: "Super School", url: baseUrl },
      license: {
        name: "Proprietary — Super School (internal use only)",
        url: baseUrl,
      },
    },
    servers: [
      { url: baseUrl, description: "Configured app URL (NEXT_PUBLIC_APP_URL)" },
      { url: "http://localhost:3000", description: "Local development" },
    ],
    tags,
    security: [{ bearerAuth: [] }],
    paths: withOperationIds(allPaths),
    components: {
      securitySchemes,
      schemas,
      responses,
    },
  };
}
