import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Vitest config (Phase 12 — hardening). Unit tests cover the **pure** business-logic libraries
 * (pricing, salary, geo, signature, time) — the legacy-math ports that must stay faithful. The
 * `@/` alias mirrors `tsconfig.json` so tests import modules the same way the app does. Tests run
 * in a Node environment; server modules (Prisma, `server-only`) are intentionally out of scope —
 * those are exercised by the live-DB verification scripts and the (future) Playwright E2E pass.
 */
export default defineConfig({
  resolve: {
    alias: { "@": resolve(__dirname, "src") },
  },
  test: {
    environment: "node",
    include: ["src/**/*.{test,spec}.ts"],
    globals: false,
  },
});
