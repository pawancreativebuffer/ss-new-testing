# API Documentation (OpenAPI / Swagger)

This directory produces the **OpenAPI 3.0.3** specification for the Super School API — the
primary integration reference for the mobile apps.

## Where to find it

| URL             | What it is                                                                                                                                                  |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`/api-docs`** | Interactive **Swagger UI** — browse and "Try it out" against the live server. Click **Authorize** and paste a Bearer token to call authenticated endpoints. |
| **`/api/docs`** | The raw **OpenAPI 3.0.3 JSON**. This is the URL to import into Postman.                                                                                     |

### Import into Postman

1. Postman → **Import** → **Link**.
2. Paste `<app-url>/api/docs` (e.g. `http://localhost:3000/api/docs`).
3. Postman generates a collection with every endpoint, folder-grouped by tag.
4. Set a collection variable / Authorization header `Bearer {{access_token}}` (get a token from
   `POST /api/auth/login`).

## How it is structured

```
src/server/openapi/
├── document.ts     # assembles the full spec (info, servers, tags, security, components, paths)
├── tags.ts         # the tag list (Swagger UI / Postman folders)
├── components.ts   # securitySchemes + shared error responses + shared schemas
├── kit.ts          # authoring helpers (ok(), created(), ERR.*, jsonBody(), pathParam(), ...)
├── types.ts        # minimal OpenAPI 3.0 TypeScript types
└── paths/          # one file per feature module (auth.ts, students.ts, staff.ts, ...)
    └── index.ts    # merges every module's PathsObject
```

The spec is **hand-authored** (not generated from code) so every endpoint carries a rich
description, request schema with examples, explicit auth requirement, and example success +
error responses. It is kept **in sync with the route handlers** — when you add or change an
`app/api/**/route.ts`, update the matching `paths/<module>.ts`.

## Response envelope

Every JSON endpoint returns the same envelope (see `src/server/http.ts`):

```json
{ "data": <payload|null>, "message": "OK", "status": 200 }
```

`errors` (a `{ field: ["message"] }` map) is added only on `422` validation failures.

## Authentication

- **Mobile** — `Authorization: Bearer <access_token>` (JWT, `tokenUse:"api"`), from
  `POST /api/auth/login` or `POST /api/auth/verify-otp`. Marked `bearerAuth` in the spec.
- **Web portal** — the `ss_session` httpOnly cookie. Marked `cookieAuth`.
- Public endpoints (login, OTP, password reset, public job listings, Stripe webhook) require no auth.

## Adding a new endpoint to the docs

1. Open the matching `paths/<module>.ts` (or create one and register it in `paths/index.ts`).
2. Add the operation using the `kit` helpers — copy the shape from `paths/auth.ts` or
   `paths/staff.ts`.
3. Set `security` (`BEARER`, `COOKIE`, `BEARER_OR_COOKIE`, or `PUBLIC`), `parameters`,
   `requestBody`, and `responses` (a success plus the relevant `ERR.*`).
4. `npm run type-check` — the whole spec is typed, so mistakes surface at build time.
