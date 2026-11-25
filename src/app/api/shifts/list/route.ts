import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { shiftListQuerySchema } from "@/features/shifts/schemas";
import { listShifts } from "@/features/shifts/services/shifts.service";

export const dynamic = "force-dynamic";

/** POST /api/shifts/list — paginated shifts list (mirrors legacy `list`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "shifts" });
  if (auth.response) return auth.response;

  const parsed = shiftListQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const result = await listShifts(parsed.data);
  return jsonOk(result, "OK");
});
