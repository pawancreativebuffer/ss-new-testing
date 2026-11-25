/**
 * API contract types shared between route handlers and client data hooks.
 * Mirrors the legacy JSON envelope (CLAUDE.md §7).
 */

export interface ApiSuccess<T> {
  data: T;
  message: string;
  status: number;
}

export interface ApiError {
  message: string;
  status: number;
  errors?: Record<string, string[]>;
}

export type ApiResult<T> = ApiSuccess<T> | ApiError;

export function isApiError<T>(res: ApiResult<T>): res is ApiError {
  return (
    (res as ApiError).errors !== undefined || (res as ApiError).status >= 400
  );
}
