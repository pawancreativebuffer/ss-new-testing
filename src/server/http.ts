import "server-only";

/**
 * Route-handler helpers for producing the legacy-compatible JSON envelope from
 * `app/api/**` route handlers, plus standardized error handling so that **every**
 * API response is valid JSON with a consistent shape (CLAUDE.md §7).
 *
 * Envelope shape (success AND error):
 *   { data, message, status, errors? }
 *
 * - `data`    — the payload on success, `null` on error.
 * - `message` — a human-readable message (success or failure).
 * - `status`  — mirrors the HTTP status code (kept in the body for legacy mobile parity).
 * - `errors`  — present only on validation failures: field → messages.
 *
 * Mobile clients depend on the legacy `{ data, message, status }` envelope, so the
 * keys are additive only (errors carry `data: null`); nothing was removed.
 */
import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { logger } from "@/lib/logger";
import type { Uploadable } from "@/server/storage";
import { takeUploadedKey } from "@/server/storage/uploads";

export type FieldErrors = Record<string, string[]>;

/** The single response shape every API route returns. */
export interface ApiEnvelope<T = unknown> {
  data: T | null;
  message: string;
  status: number;
  errors?: FieldErrors;
}

export function jsonOk<T>(data: T, message = "OK", status = 200) {
  return NextResponse.json<ApiEnvelope<T>>(
    { data, message, status },
    { status },
  );
}

export function jsonError(message: string, status = 400, errors?: FieldErrors) {
  const body: ApiEnvelope<null> = { data: null, message, status };
  if (errors && Object.keys(errors).length > 0) body.errors = errors;
  return NextResponse.json<ApiEnvelope<null>>(body, { status });
}

/**
 * A throwable error that maps to a standard JSON error response. Throw this from
 * services or route handlers to short-circuit with a specific status + message;
 * `apiHandler` converts it into the envelope automatically.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly errors?: FieldErrors;

  constructor(message: string, status = 400, errors?: FieldErrors) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.errors = errors;
  }
}

/** A 422 validation error built from Zod's flattened field errors. */
export function validationError(
  error: ZodError,
  message = "Please check the details and try again.",
) {
  return jsonError(message, 422, error.flatten().fieldErrors as FieldErrors);
}

/** Convert any thrown value into a standardized JSON error response. */
export function toErrorResponse(err: unknown) {
  if (err instanceof ApiError) {
    return jsonError(err.message, err.status, err.errors);
  }
  if (err instanceof ZodError) {
    return validationError(err);
  }
  // Anything else is unexpected: log the real cause, return a safe generic message.
  logger.error("Unhandled API error", err);
  return jsonError("Something went wrong on our end. Please try again.", 500);
}

/**
 * Wrap a route handler so any thrown error becomes a JSON envelope instead of an
 * HTML 500. Preserves the handler's arguments (request + the `{ params }` context
 * for dynamic segments), so it works for both `GET(request)` and
 * `GET(request, { params })` style handlers.
 *
 * Usage:
 *   export const GET = apiHandler(async (request) => { ... });
 *   export const GET = apiHandler(async (request, { params }) => { ... });
 */
export function apiHandler<Args extends unknown[]>(
  handler: (...args: Args) => Response | Promise<Response>,
) {
  return async (...args: Args): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (err) {
      return toErrorResponse(err);
    }
  };
}

/**
 * Reading a request that may be JSON or multipart.
 *
 * A browser form posts a file; a phone posts the same thing as
 * `multipart/form-data`; and plenty of callers have nothing to attach and send
 * plain JSON. Every route that accepts an optional file was writing the same
 * twenty lines to tell the two apart, so it lives here once.
 *
 * Field values come back as strings — `z.coerce` on the route's schema turns
 * them into numbers and dates, exactly as it does for a JSON body.
 */
export interface BodyWithFile {
  /** The parsed body, ready for the route's schema. */
  body: unknown;
  /** The uploaded file under `fileField`, or null when none was sent. */
  file: File | null;
}

export async function readBodyWithFile(
  request: Request,
  fileField: string,
): Promise<BodyWithFile | null> {
  const contentType = request.headers.get("content-type") ?? "";

  if (!contentType.includes("multipart/form-data")) {
    const body = await request.json().catch(() => null);
    return body === null ? null : { body, file: null };
  }

  const form = await request.formData().catch(() => null);
  if (!form) return null;

  const body: Record<string, unknown> = {};
  let file: File | null = null;

  /*
   * A whole body in one field, for payloads that are not flat.
   *
   * `FormData` only carries strings, so a student's guardians and medications
   * cannot travel as fields — they would arrive as "[object Object]". Senders
   * with nested data put the JSON under `payload` and the file beside it.
   */
  const payload = form.get("payload");
  if (typeof payload === "string" && payload.trim()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch {
      return null; // the caller answers 400, as it does for bad JSON
    }
    const image = form.get(fileField);
    return {
      body: parsed,
      file: image instanceof File && image.size > 0 ? image : null,
    };
  }

  for (const [key, value] of form.entries()) {
    if (key === fileField) {
      if (value instanceof File && value.size > 0) file = value;
      continue;
    }
    // An empty field is an absent one: a form sends "" where JSON omits the
    // key, and a schema's `.optional()` should see the same thing either way.
    if (typeof value === "string" && value === "") continue;
    body[key] = value;
  }

  return { body, file };
}

/**
 * The same, but a file may also arrive as a key.
 *
 * A client that uploaded straight to S3 has no bytes to send — it sends the key
 * it was given, as `<field>_key`, in the body. This hands the caller the same
 * thing either way, so a route and the service under it do not care which
 * happened. The key is checked against the bucket first (`takeUploadedKey`), so
 * a made-up one is simply ignored rather than stored.
 */
export async function readBodyWithUpload(
  request: Request,
  fileField: string,
): Promise<{ body: unknown; file: Uploadable | null } | null> {
  const read = await readBodyWithFile(request, fileField);
  if (!read) return null;
  if (read.file) return read;

  const body = read.body as Record<string, unknown> | null;
  const key =
    body && typeof body === "object"
      ? await takeUploadedKey(body[`${fileField}_key`])
      : null;
  return { body: read.body, file: key ? { key } : null };
}

/**
 * A file from a multipart form, whether it came as bytes or as a key.
 *
 * For the routes that read `FormData` themselves. `form.get("image")` for the
 * bytes, `form.get("image_key")` for something already uploaded to S3.
 */
export async function fileOrKey(
  form: FormData,
  field: string,
): Promise<Uploadable | null> {
  const value = form.get(field);
  if (value instanceof File && value.size > 0) return value;

  const key = await takeUploadedKey(form.get(`${field}_key`));
  return key ? { key } : null;
}
