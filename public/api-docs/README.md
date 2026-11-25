# Super School API Documentation

This folder contains the **OpenAPI 3.0** documentation for the Super School HTTP API and a
self-contained **Swagger UI** viewer.

## Files

| File | Purpose |
| --- | --- |
| `superschool.openapi.json` | The combined OpenAPI 3.0.3 specification (App + Web APIs). |
| `index.html` | Swagger UI viewer (loads swagger-ui-dist from a CDN). |
| `README.md` | This file. |

**The JSON is generated, not edited.** It is written from the definitions under
`src/server/openapi/` — the same ones `GET /api/docs` builds at runtime — by:

```bash
npm run docs:openapi
```

Run that whenever a route's auth, body or responses change, and commit the result. It used to
be maintained by hand, which is how it spent months describing endpoints as open that had
since been closed; that is worse than no documentation, because somebody believes it.

## Viewing the docs (Swagger UI)

The docs are served as static assets, so they work under `next dev` and `next start`:

1. Start the app: `npm run dev` (or `npm run build && npm run start`).
2. Open **http://localhost:3000/api-docs/index.html** in a browser.

   > Use the full `/index.html` path. Next.js serves files in `public/` by exact path and does
   > **not** resolve a bare directory (`/api-docs/`) to its `index.html`, so `/api-docs/` 404s.

The page loads the spec from `/api/docs` on the same origin, so what you read in the browser
is always what the server is actually serving — it cannot be the stale copy. That does mean
the app has to be running; opening `index.html` from a bare static file server will not find
it, and `superschool.openapi.json` beside it is the file to point such a viewer at.

> The viewer uses `swagger-ui-dist` from unpkg (a CDN). No npm dependencies were added to the
> project. If you need a fully offline viewer, vendor `swagger-ui.css`, `swagger-ui-bundle.js`
> and `swagger-ui-standalone-preset.js` into this folder and update the `<link>`/`<script>` URLs.

## Importing into Postman

The specification is a standard OpenAPI 3.0 document and imports directly:

1. Postman → **Import** → **Link** → paste `http://localhost:3000/api/docs` (any
   deployed URL works the same way).
2. Postman generates a collection with a folder per tag
   (e.g. *App · Students*, *App · Attendance*, *Web · Jobs*, *Web · System*).
3. Set the collection/environment variables:
   - `baseUrl` / server → `http://localhost:3000`
   - For **App API** requests, add an `Authorization: Bearer <access_token>` header (get a
     token from `POST /api/auth/login` or `POST /api/auth/verify-otp`).
   - For **Web** download/export requests, either send a Bearer token or an `ss_session` cookie.

## Modules & tags

The endpoints are grouped into two logical modules (see the `x-tagGroups` extension, honored by
Redoc/Scalar; Swagger UI shows the tags directly, prefixed for grouping):

- **App APIs (Mobile)** — `App · *` tags. Authenticate with `Authorization: Bearer <token>`.
- **Web APIs (Panel / Public / Infra)** — `Web · *` tags. Public storefront (jobs), file
  downloads/exports (session cookie or Bearer), Stripe webhook, cron dispatcher, health checks,
  and the uploads passthrough.

## Response envelope

Every JSON endpoint returns the same shape (see `server/http.ts`):

```json
{ "data": {}, "message": "OK", "status": 200 }
```

- `data` — payload on success, `null` on error.
- `message` — human-readable message.
- `status` — the **numeric** HTTP status code, mirrored into the body for legacy mobile parity.
- `errors` — present **only** on `422` validation failures: `{ "field": ["message", ...] }`.

## Regenerating

The spec is assembled from per-feature fragments. This documentation is descriptive only — no
routes, payloads, or response structures were changed. When you add or change an endpoint, update
the corresponding path entry under `src/server/openapi/paths/`.
