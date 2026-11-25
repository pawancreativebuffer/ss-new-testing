import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { shiftApiUpdateSchema } from "@/features/shifts/schemas";
import { updateShiftName } from "@/features/shifts/services/shifts.service";

/** POST /api/shifts/update — update a shift's name (mirrors legacy `update`, id in body). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAdminApi(request, {
    module: "shifts",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = shiftApiUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const outcome = await updateShiftName(
    parsed.data.id,
    parsed.data.name,
    auth.user.id,
  );
  if (outcome === "not-found")
    return jsonError(
      "We could not find that shift. It may have been removed.",
      404,
    );
  return jsonOk(
    { id: parsed.data.id },
    outcome === "updated"
      ? "Shift updated successfully."
      : "Nothing to update!.",
  );
});
