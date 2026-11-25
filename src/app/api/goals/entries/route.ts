import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk, validationError } from "@/server/http";
import { saveDaySchema } from "@/features/goals/schemas";
import { saveDay } from "@/features/goals/services/goals.service";

/**
 * POST /api/goals/entries — one day of one item, saved whole.
 *
 * Every attempt and every extra value the form holds arrives together and
 * replaces that day, so what a teacher sees on screen is what the record says.
 * Staff only — a family reads this module and never writes to it.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "goal_week",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const parsed = saveDaySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success) return validationError(parsed.error);

  const ok = await saveDay(parsed.data, auth.user);
  if (!ok)
    return jsonError(
      "We could not find that goal. It may have been removed.",
      404,
    );
  return jsonOk(null, "Saved.");
});
