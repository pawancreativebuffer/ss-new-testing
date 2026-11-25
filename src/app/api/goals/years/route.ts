import { z } from "zod";

import { authorizeAdminApi, authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk, validationError } from "@/server/http";
import * as repo from "@/server/repositories/goals.repository";

export const dynamic = "force-dynamic";

const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-06-30");

const yearSchema = z.object({
  id: z.coerce.number().int().positive().optional().nullable(),
  name: z.string().trim().min(1, "Name the year").max(64),
  /** The year new goals and this week's sheet are read in. */
  is_default: z.coerce.boolean().default(false),
  quarters: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(64),
        start_date: isoDate,
        end_date: isoDate,
      }),
    )
    .max(8),
});

/**
 * GET /api/goals/years — every school year, with its quarters.
 *
 * The default year comes first. Old years are kept: a report written in one is
 * read through that year's dates, which is why next September is a new year
 * here rather than an edit to this one.
 */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, {
    module: ["goal_week", "goal_assessments", "goal_setup"],
  });
  if (auth.response) return auth.response;

  const [years, quarters] = await Promise.all([
    repo.years(),
    repo.quarters(null),
  ]);

  return jsonOk(
    years.map((year) => ({
      id: Number(year.id),
      name: year.name,
      is_default: year.is_default === 1,
      quarters: quarters
        .filter((quarter) => Number(quarter.year_id) === Number(year.id))
        .map((quarter) => ({
          id: Number(quarter.id),
          name: quarter.name,
          start_date: quarter.start_date.toISOString().slice(0, 10),
          end_date: quarter.end_date.toISOString().slice(0, 10),
        })),
    })),
    "OK",
  );
});

/**
 * POST /api/goals/years — write one year down.
 *
 * Sent without an id it creates a year; with one it rewrites that year's
 * quarters and nothing else. Marking it the default takes the flag off
 * whichever year had it.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAdminApi(request, {
    module: "goal_setup",
    needed: "admin",
  });
  if (auth.response) return auth.response;

  const parsed = yearSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return validationError(parsed.error);

  const input = parsed.data;
  const backwards = input.quarters.some(
    (quarter) => quarter.end_date < quarter.start_date,
  );
  if (backwards) {
    return jsonError("A quarter cannot end before it starts.", 422);
  }

  const id = await repo.saveYear(
    {
      id: input.id ?? null,
      name: input.name,
      is_default: input.is_default,
      quarters: input.quarters.map((quarter) => ({
        name: quarter.name,
        start_date: new Date(`${quarter.start_date}T00:00:00.000Z`),
        end_date: new Date(`${quarter.end_date}T00:00:00.000Z`),
      })),
    },
    auth.user.id,
  );

  return jsonOk({ id }, "School year saved.");
});
