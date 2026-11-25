import { NextResponse } from "next/server";

import { logger } from "@/lib/logger";
import { JOBS } from "@/server/jobs";
import { checkCronAuth } from "@/server/jobs/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/cron/[job] — run a background job (Phase 11). Replaces Laravel's scheduler: an
 * external scheduler (system cron, Vercel Cron, GitHub Actions…) hits this endpoint on the job's
 * cadence with the `CRON_SECRET`. GET is also accepted so simple schedulers can use a plain URL.
 * See `server/jobs/index.ts` for the slug → command map and suggested cadences.
 */
async function handle(
  request: Request,
  ctx: { params: Promise<{ job: string }> },
) {
  const auth = await checkCronAuth(request);
  if (auth === "unconfigured") {
    return NextResponse.json(
      {
        error:
          "Background jobs are not configured (set CRON_SECRET or AUTH_SECRET).",
      },
      { status: 503 },
    );
  }
  if (auth === "unauthorized") {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { job } = await ctx.params;
  const runner = JOBS[job];
  if (!runner) {
    return NextResponse.json(
      { error: `Unknown job '${job}'.`, available: Object.keys(JOBS) },
      { status: 404 },
    );
  }

  try {
    const result = await runner();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    logger.error(`Cron job '${job}' failed`, err);
    return NextResponse.json(
      { ok: false, job, error: "Job failed." },
      { status: 500 },
    );
  }
}

export const POST = handle;
export const GET = handle;
