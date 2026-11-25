import { apiHandler, jsonOk } from "@/server/http";

/**
 * Health-check endpoint. Demonstrates the legacy-compatible JSON envelope
 * (`{ data, message, status }`) that all `app/api/**` handlers return (CLAUDE.md §7).
 */
export const GET = apiHandler(() =>
  jsonOk({ status: "ok", uptime: process.uptime() }, "Service healthy"),
);
