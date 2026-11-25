/**
 * Shared OpenAPI components: security schemes, the standard error responses, and
 * reusable schemas referenced across many endpoints. Path files reference these via
 * `$ref` (e.g. `ERR.unauthorized` → `#/components/responses/Unauthorized`) so the
 * envelope/error contract is defined exactly once.
 */
import { envelope, errorExample } from "./kit";
import type { ResponseObject, SchemaObject } from "./types";

/** Security schemes: the mobile Bearer token and the web session cookie. */
export const securitySchemes: Record<string, unknown> = {
  bearerAuth: {
    type: "http",
    scheme: "bearer",
    bearerFormat: "JWT",
    description:
      "Mobile API access token. Obtain it from `POST /api/auth/login` (or the OTP " +
      "verify endpoint) and send it as `Authorization: Bearer <access_token>` on every " +
      'authenticated request. Tokens are signed JWTs minted with `tokenUse: "api"`.',
  },
  cookieAuth: {
    type: "apiKey",
    in: "cookie",
    name: "ss_session",
    description:
      "Web portal session — an httpOnly JWT cookie set by the browser login flow. " +
      "Used by the school-management portal; mobile clients should use `bearerAuth` instead.",
  },
};

/** The generic error-envelope schema `{ data: null, message, status, errors? }`. */
const errorEnvelopeSchema: SchemaObject = {
  type: "object",
  required: ["data", "message", "status"],
  properties: {
    data: { type: "object", nullable: true, example: null },
    message: {
      type: "string",
      description: "Human-readable error message.",
      example: "Your session has expired. Please sign in again.",
    },
    status: {
      type: "integer",
      description:
        "Mirrors the HTTP status code (kept in the body for mobile parity).",
      example: 401,
    },
    errors: {
      type: "object",
      nullable: true,
      description:
        "Present only on 422 validation failures: a map of field name → array of messages.",
      additionalProperties: { type: "array", items: { type: "string" } },
      example: { password: ["Password is required"] },
    },
  },
};

function errorResponse(
  description: string,
  status: number,
  message: string,
  withErrors = false,
): ResponseObject {
  const example: Record<string, unknown> = errorExample(status, message);
  if (withErrors) {
    example.errors = { field: ["Validation message"] };
  }
  return {
    description,
    content: {
      "application/json": { schema: errorEnvelopeSchema, example },
    },
  };
}

/** Standard error responses, referenced by every path via `$ref`. */
export const responses: Record<string, ResponseObject> = {
  BadRequest: errorResponse(
    "Malformed request.",
    400,
    "We could not read that request. Please go back and try again.",
  ),
  Unauthorized: errorResponse(
    "Authentication is missing or the access token is invalid/expired.",
    401,
    "Your session has expired. Please sign in again.",
  ),
  Forbidden: errorResponse(
    "Authenticated, but the user's role is not permitted to access this resource.",
    403,
    "Only the school office can do this.",
  ),
  NotFound: errorResponse(
    "The requested resource does not exist (or has been soft-deleted).",
    404,
    "We could not find that record. It may have been removed.",
  ),
  Conflict: errorResponse(
    "The request conflicts with the current state (e.g. a duplicate email/phone).",
    409,
    "This email is already in use.",
  ),
  ValidationError: errorResponse(
    "The request body/query failed validation. `errors` maps each field to its messages.",
    422,
    "Please check the details and try again.",
    true,
  ),
  ServerError: errorResponse(
    "An unexpected server error occurred.",
    500,
    "Something went wrong on our end. Please try again.",
  ),
};

/** Reusable data schemas shared across modules. */
export const schemas: Record<string, SchemaObject> = {
  /** The success envelope shape (documentation reference — most responses inline their own). */
  ApiEnvelope: envelope(
    {
      type: "object",
      nullable: true,
      description: "The endpoint-specific payload (object, array, or null).",
    },
    { message: "OK", status: 200 },
  ),

  /** The authenticated user payload returned by login / `GET /api/auth/me`. */
  AuthUser: {
    type: "object",
    properties: {
      id: { type: "integer", example: 42 },
      name: { type: "string", example: "Jane Teacher" },
      role: {
        type: "integer",
        description:
          "Integer role: 1 Admin · 2 Teacher · 3 Kid · 4 Frontend User · 5 School Admin · 6 Fundraising · 7 Parent.",
        example: 2,
      },
      roleName: { type: "string", example: "Teacher" },
      email: {
        type: "string",
        format: "email",
        nullable: true,
        example: "jane@school.org",
      },
      username: { type: "string", nullable: true, example: "jane.t" },
      image: {
        type: "string",
        nullable: true,
        example: "storage/images/users/42.jpg",
      },
    },
  },
};
