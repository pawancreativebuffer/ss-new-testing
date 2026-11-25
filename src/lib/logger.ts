/**
 * Minimal isomorphic logger. Swap the sink for a real provider (e.g. Sentry, Axiom)
 * without touching call sites. Keeps `console` usage in one lint-allowed place.
 */
import { env } from "@/config/env";

type Level = "debug" | "info" | "warn" | "error";

function emit(level: Level, message: string, meta?: unknown) {
  if (level === "debug" && env.NODE_ENV === "production") return;
  const payload = meta === undefined ? "" : meta;
  // eslint-disable-next-line no-console
  console[level === "debug" ? "log" : level](`[${level}] ${message}`, payload);
}

export const logger = {
  debug: (m: string, meta?: unknown) => emit("debug", m, meta),
  info: (m: string, meta?: unknown) => emit("info", m, meta),
  warn: (m: string, meta?: unknown) => emit("warn", m, meta),
  error: (m: string, meta?: unknown) => emit("error", m, meta),
};
