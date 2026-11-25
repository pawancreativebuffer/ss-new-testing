import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { canReadKid } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { medicineAdminSchema } from "@/features/medical/schemas";
import { assignMedicineAdmin } from "@/features/medical/services/medical.service";

/**
 * POST /api/students/add-medicine-admin — set the staff member who administers a
 * medication (mirrors legacy API `addMedicineAdmin`). Returns the assigned teacher name
 * ("N/A" if missing).
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "student_health",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = medicineAdminSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  /* A teacher's reach is the children on their own roster; the office's is the
     whole school — the same rule every other endpoint about a child applies. */
  if (!(await canReadKid(auth.user, parsed.data.student_id, "student_health")))
    return jsonError(
      "This student's records are open to their family and their own teachers only.",
      403,
    );

  const result = await assignMedicineAdmin(parsed.data, auth.user.id);
  if (!result)
    return jsonError(
      "We could not find that medication. It may have been removed.",
      404,
    );
  return jsonOk(result, "Medicine admin updated successfully");
});
