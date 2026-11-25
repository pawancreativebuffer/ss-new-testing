import { z } from "zod";

import { authorizeAdminApi, authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk, validationError } from "@/server/http";
import * as repo from "@/server/repositories/goals.repository";

export const dynamic = "force-dynamic";

/**
 * GET /api/goals/day-statuses — why a day has no work on it.
 *
 * ABST, NO SCHOOL, PDD, a field trip… the words the school's report prints.
 * In a table so a school can add its own without a release.
 */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: ["goal_week", "goal_assessments", "goal_setup"],
  });
  if (auth.response) return auth.response;

  const rows = await repo.dayStatuses();
  return jsonOk(
    rows.map((row) => ({ code: row.code, label: row.label })),
    "OK",
  );
});

/** A code is what the entries store; the label is what the report prints. */
const statusesSchema = z.object({
  statuses: z
    .array(
      z.object({
        code: z
          .string()
          .trim()
          .min(1)
          .max(32)
          .regex(/^[a-z0-9_]+$/, "Use lower-case letters, numbers and _"),
        label: z.string().trim().min(1).max(64),
      }),
    )
    .max(40),
});

/**
 * POST /api/goals/day-statuses — the school's own list of non-teaching days.
 *
 * Replaced whole. Days already marked with a word that is taken off the list
 * keep reading correctly: the row is retired, never deleted.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAdminApi(request, {
    module: "goal_setup",
    needed: "admin",
  });
  if (auth.response) return auth.response;

  const parsed = statusesSchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success) return validationError(parsed.error);

  const seen = new Set<string>();
  for (const row of parsed.data.statuses) {
    if (seen.has(row.code)) {
      return validationError(
        new z.ZodError([
          {
            code: "custom",
            path: ["statuses"],
            message: `"${row.code}" is in the list twice.`,
          },
        ]),
      );
    }
    seen.add(row.code);
  }

  await repo.saveDayStatuses(parsed.data.statuses);
  return jsonOk({ saved: parsed.data.statuses.length }, "Days off updated.");
});
