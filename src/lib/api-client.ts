/**
 * Shared Axios instance for talking to the app's API routes (and, during migration,
 * the legacy Laravel API). Centralizes base URL, auth header injection, and error
 * normalization so features never configure Axios themselves.
 *
 * Placeholder foundation: token retrieval and refresh are stubbed — wire them to the
 * real auth store/session in the auth feature.
 */
import axios, {
  type AxiosError,
  type AxiosInstance,
  type AxiosRequestConfig,
} from "axios";

import { env } from "@/config/env";

/** Shape the legacy API returns: `{ data, message, status }` (CLAUDE.md §7). */
export interface ApiEnvelope<T = unknown> {
  data: T;
  message: string;
  status: number;
}

export interface NormalizedApiError {
  status: number;
  message: string;
  details?: unknown;
}

export const apiClient: AxiosInstance = axios.create({
  baseURL: env.NEXT_PUBLIC_API_BASE_URL,
  timeout: 30_000,
  headers: { "Content-Type": "application/json" },
});

/** Attach the bearer token. Replace with the real token source during auth migration. */
apiClient.interceptors.request.use((config) => {
  const token = getAuthToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

/** Normalize errors into a predictable shape for the UI / React Query. */
apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<{ message?: string }>) => {
    const normalized: NormalizedApiError = {
      status: error.response?.status ?? 0,
      message:
        error.response?.data?.message ??
        error.message ??
        "Something went wrong. Please try again.",
      details: error.response?.data,
    };
    return Promise.reject(normalized);
  },
);

/** Thin typed helpers so callers don't unwrap `response.data` repeatedly. */
export async function apiGet<T>(url: string, config?: AxiosRequestConfig) {
  const res = await apiClient.get<T>(url, config);
  return res.data;
}

export async function apiPost<T>(
  url: string,
  body?: unknown,
  config?: AxiosRequestConfig,
) {
  const res = await apiClient.post<T>(url, body, config);
  return res.data;
}

// --- placeholder token accessor -------------------------------------------------
// TODO(auth-migration): read from the auth store / httpOnly cookie session instead.
function getAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem("ss-auth-token");
  } catch {
    return null;
  }
}
