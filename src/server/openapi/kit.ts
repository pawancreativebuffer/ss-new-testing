/**
 * Authoring helpers ("kit") for the OpenAPI documentation. These keep the per-module
 * path files (`src/server/openapi/paths/*.ts`) compact and consistent:
 *
 *   - `BEARER` / `COOKIE` — reusable `security` arrays.
 *   - `envelope()` — wrap a `data` schema in the app's standard `{ data, message, status }`
 *     response envelope (see `src/server/http.ts`).
 *   - `ok()` / `created()` / `noEnvelope()` — success `ResponseObject` builders.
 *   - `ERR` — `$ref`s to the shared error responses defined in `components.ts`.
 *   - `jsonBody()` / `formBody()` — `RequestBodyObject` builders.
 *   - `pathParam()` / `queryParam()` — `ParameterObject` builders.
 *   - `paginationParams` — the shared list query params (page/perPage/search).
 *
 * Nothing here changes runtime behavior — it is documentation only.
 */
import type {
  MediaTypeObject,
  ParameterObject,
  RequestBodyObject,
  ResponseObject,
  SchemaObject,
  SecurityRequirementObject,
} from "./types";

/** Endpoint requires a mobile `Authorization: Bearer <access_token>` header. */
export const BEARER: SecurityRequirementObject[] = [{ bearerAuth: [] }];

/** Endpoint is authenticated by the web session cookie (portal / server actions). */
export const COOKIE: SecurityRequirementObject[] = [{ cookieAuth: [] }];

/** Endpoint accepts either the Bearer token OR the session cookie. */
export const BEARER_OR_COOKIE: SecurityRequirementObject[] = [
  { bearerAuth: [] },
  { cookieAuth: [] },
];

/** Endpoint is public — no authentication. */
export const PUBLIC: SecurityRequirementObject[] = [];

/**
 * Wrap a `data` schema in the standard response envelope
 * `{ data, message, status, errors? }` returned by every JSON route (`jsonOk`).
 */
export function envelope(
  dataSchema: SchemaObject,
  opts: { message?: string; status?: number } = {},
): SchemaObject {
  const { message = "OK", status = 200 } = opts;
  return {
    type: "object",
    required: ["data", "message", "status"],
    properties: {
      data: dataSchema,
      message: { type: "string", example: message },
      status: { type: "integer", example: status },
    },
  };
}

/** Build the `content` map for a `application/json` response/body. */
function jsonContent(
  schema: SchemaObject,
  example?: unknown,
): Record<string, MediaTypeObject> {
  const media: MediaTypeObject = { schema };
  if (example !== undefined) media.example = example;
  return { "application/json": media };
}

/**
 * A `200 OK` success response whose `data` is `dataSchema`, wrapped in the envelope.
 * Pass a fully-formed `example` object (the whole envelope) to override the auto example.
 */
export function ok(
  description: string,
  dataSchema: SchemaObject,
  opts: { message?: string; example?: unknown } = {},
): ResponseObject {
  const schema = envelope(dataSchema, { message: opts.message, status: 200 });
  return { description, content: jsonContent(schema, opts.example) };
}

/** A `201 Created` success response wrapped in the envelope. */
export function created(
  description: string,
  dataSchema: SchemaObject,
  opts: { message?: string; example?: unknown } = {},
): ResponseObject {
  const schema = envelope(dataSchema, {
    message: opts.message ?? "Created",
    status: 201,
  });
  return { description, content: jsonContent(schema, opts.example) };
}

/** A success response with a raw (non-enveloped) JSON body — e.g. health checks. */
export function rawJson(
  description: string,
  schema: SchemaObject,
  example?: unknown,
): ResponseObject {
  return { description, content: jsonContent(schema, example) };
}

/** A binary file download response (PDF / Excel / image). */
export function fileResponse(
  description: string,
  contentType = "application/pdf",
): ResponseObject {
  return {
    description,
    content: {
      [contentType]: { schema: { type: "string", format: "binary" } },
    },
  };
}

/** A redirect response (3xx) — used by checkout / OAuth-style flows. */
export function redirect(description: string): ResponseObject {
  return {
    description,
    headers: {
      Location: {
        description: "URL to redirect the client to.",
        schema: { type: "string", format: "uri" },
      },
    },
  };
}

/** `$ref`s to the shared error responses defined in `components.ts`. */
export const ERR = {
  badRequest: { $ref: "#/components/responses/BadRequest" },
  unauthorized: { $ref: "#/components/responses/Unauthorized" },
  forbidden: { $ref: "#/components/responses/Forbidden" },
  notFound: { $ref: "#/components/responses/NotFound" },
  conflict: { $ref: "#/components/responses/Conflict" },
  validation: { $ref: "#/components/responses/ValidationError" },
  serverError: { $ref: "#/components/responses/ServerError" },
} as const;

/** Build a JSON request body. */
export function jsonBody(
  schema: SchemaObject,
  opts: { description?: string; required?: boolean; example?: unknown } = {},
): RequestBodyObject {
  return {
    description: opts.description,
    required: opts.required ?? true,
    content: jsonContent(schema, opts.example),
  };
}

/** Build a `multipart/form-data` request body (file uploads). */
export function formBody(
  schema: SchemaObject,
  opts: { description?: string; required?: boolean; example?: unknown } = {},
): RequestBodyObject {
  const media: MediaTypeObject = { schema };
  if (opts.example !== undefined) media.example = opts.example;
  return {
    description: opts.description,
    required: opts.required ?? true,
    content: { "multipart/form-data": media },
  };
}

/** Build a path parameter (always required). */
export function pathParam(
  name: string,
  description: string,
  schema: SchemaObject = { type: "integer" },
  example?: unknown,
): ParameterObject {
  return {
    name,
    in: "path",
    required: true,
    description,
    schema,
    ...(example !== undefined ? { example } : {}),
  };
}

/** Build a query parameter. */
export function queryParam(
  name: string,
  description: string,
  schema: SchemaObject = { type: "string" },
  opts: { required?: boolean; example?: unknown } = {},
): ParameterObject {
  return {
    name,
    in: "query",
    required: opts.required ?? false,
    description,
    schema,
    ...(opts.example !== undefined ? { example: opts.example } : {}),
  };
}

/** The shared server-paginated list query params (see `paginationSchema` / `ServerDataTable`). */
export const paginationParams: ParameterObject[] = [
  queryParam("page", "1-based page number.", { type: "integer", default: 1 }),
  queryParam("pageSize", "Rows per page (1–100). Defaults to 20.", {
    type: "integer",
    default: 20,
  }),
  queryParam("search", "Debounced free-text search term.", { type: "string" }),
  queryParam("sortBy", "Column id to sort by (allow-listed per endpoint).", {
    type: "string",
  }),
  queryParam("sortDir", "Sort direction.", {
    type: "string",
    enum: ["asc", "desc"],
    default: "asc",
  }),
];

/**
 * The shared server-paginated list params as a JSON **request body** schema — the
 * body-borne counterpart of `paginationParams` (see `paginationSchema`). All fields are
 * optional; the endpoint applies the documented defaults.
 */
export const paginationBody: SchemaObject = {
  type: "object",
  properties: {
    page: { type: "integer", description: "1-based page number.", default: 1 },
    pageSize: {
      type: "integer",
      description: "Rows per page (1–100). Defaults to 20.",
      default: 20,
    },
    search: {
      type: "string",
      description: "Debounced free-text search term.",
    },
    sortBy: {
      type: "string",
      description: "Column id to sort by (allow-listed per endpoint).",
    },
    sortDir: {
      type: "string",
      enum: ["asc", "desc"],
      default: "asc",
      description: "Sort direction.",
    },
  },
};

/**
 * Wrap an item schema in the standard paginated list payload
 * `{ items, page, pageSize, total, totalPages }` (see `pageResult`).
 */
export function pageResultSchema(itemSchema: SchemaObject): SchemaObject {
  return {
    type: "object",
    properties: {
      items: { type: "array", items: itemSchema },
      page: { type: "integer", example: 1 },
      pageSize: { type: "integer", example: 20 },
      total: { type: "integer", example: 128 },
      totalPages: { type: "integer", example: 7 },
    },
  };
}

/** A reusable `data: null` example for error envelopes. */
export function errorExample(status: number, message: string) {
  return { data: null, message, status };
}
