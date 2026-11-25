import type { NextRequest } from "next/server";

import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk, validationError } from "@/server/http";
import { weekQuerySchema } from "@/features/goals/schemas";
import { getWeek } from "@/features/goals/services/goals.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/goals/{id}/week?date=YYYY-MM-DD — Monday to Friday of that week.
 *
 * Worked out from the entries between two dates, never stored: reading last
 * term's week costs one query and creates nothing.
 */
export const GET = apiHandler(
  async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> },
  ) => {
    const auth = await authorizeAnyApi(request, {
      module: ["goal_week", "goal_assessments"],
    });
    if (auth.response) return auth.response;
    const user = auth.user;

    const { id } = await params;
    const parsed = weekQuerySchema.safeParse(
      Object.fromEntries(request.nextUrl.searchParams),
    );
    if (!parsed.success) return validationError(parsed.error);

    const week = await getWeek(Number(id), parsed.data.date, user);
    if (!week)
      return jsonError(
        "We could not find that goal. It may have been removed.",
        404,
      );
    return jsonOk(week, "OK");
  },
);
