import "server-only";

/**
 * Auth guard for the `/api/cron/*` background-job endpoints (Phase 11). Replaces Laravel's
 * `php artisan schedule:run` (which ran trusted on the server) with HTTP endpoints a scheduler
 * hits. Two ways in:
 *
 * - the shared `CRON_SECRET`, as `Authorization: Bearer <secret>`, an `x-cron-secret` header, or
 *   a `?secret=` query param — for running a job by hand or from an external scheduler;
 * - a short-lived JWT signed with `AUTH_SECRET` and `tokenUse: "cron"` — what the socket
 *   server's scheduler sends (`socket-server/scheduler.ts`), so no extra secret has to be set.
 *   Session and API tokens carry `tokenUse` "session"/"api" and are never accepted here.
 *
 * With neither secret configured the endpoints refuse to run, so jobs are never publicly
 * triggerable.
 */
import { jwtVerify } from "jose";

import { env } from "@/config/env";

export type CronAuth = "ok" | "unconfigured" | "unauthorized";

export async function checkCronAuth(request: Request): Promise<CronAuth> {
  const secret = env.CRON_SECRET;
  const authSecret = env.AUTH_SECRET;
  if (!secret && !authSecret) return "unconfigured";

  const header = request.headers.get("authorization");
  const bearer = header?.startsWith("Bearer ")
    ? header.slice("Bearer ".length).trim()
    : null;
  const headerSecret = request.headers.get("x-cron-secret");
  const querySecret = new URL(request.url).searchParams.get("secret");

  const provided = bearer ?? headerSecret ?? querySecret;
  if (!provided) return "unauthorized";
  if (secret && provided === secret) return "ok";

  if (bearer && authSecret) {
    try {
      const { payload } = await jwtVerify(
        bearer,
        new TextEncoder().encode(authSecret),
      );
      if (payload.tokenUse === "cron") return "ok";
    } catch {
      // Not a valid cron token — fall through.
    }
  }
  return "unauthorized";
}
