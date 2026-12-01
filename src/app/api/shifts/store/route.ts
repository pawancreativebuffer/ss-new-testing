import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { shiftFormSchema } from "@/features/shifts/schemas";
import { createShift } from "@/features/shifts/services/shifts.service";

/** POST /api/shifts/store — create a shift (mirrors legacy `store`). */
export const POST = apiHandler(async (request: Request) => {
  /* Creating a shift is Admin on Shifts for a written role; Write only edits. */
  const auth = await authorizeAdminApi(request, {
    module: "shifts",
    needed: "admin",
  });
  if (auth.response) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = shiftFormSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const id = await createShift(parsed.data, auth.user.id);
  return jsonOk({ id }, "Shift created successfully.", 201);
});
