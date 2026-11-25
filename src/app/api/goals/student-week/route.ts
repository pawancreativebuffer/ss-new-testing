import { z } from "zod";

import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk, validationError } from "@/server/http";
import { getStudentWeek } from "@/features/goals/services/goals.service";

export const dynamic = "force-dynamic";

const sheetSchema = z.object({
  kid_id: z.coerce.number().int().positive(),
  /** Any day inside the week; the Monday is worked out from it. */
  date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

/**
 * POST /api/goals/student-week — one child's whole week, every goal on it.
 *
 * The sheet the school keeps: each goal's Monday-to-Friday grid one after
 * another, with IXL appended at the end as it is on the paper.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, { module: "goal_week" });
  if (auth.response) return auth.response;
  const user = auth.user;

  const parsed = sheetSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return validationError(parsed.error);

  return jsonOk(
    await getStudentWeek(parsed.data.kid_id, parsed.data.date, user),
    "OK",
  );
});
