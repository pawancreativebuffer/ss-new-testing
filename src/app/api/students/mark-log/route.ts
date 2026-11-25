import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { canReadKid } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { markLogSchema } from "@/features/medical/schemas";
import {
  markMedicationLog,
  medicationLogKidId,
} from "@/features/medical/services/medical.service";

/**
 * POST /api/students/mark-log — mark a medication log given (status default 1,
 * `added_by`=auth) (mirrors legacy API `marklog`).
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "student_health",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = markLogSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  /* The dose belongs to a child: a teacher signs for the children in their own
     rooms, the office for anyone. */
  const kidId = await medicationLogKidId(parsed.data.id);
  if (kidId == null)
    return jsonError(
      "We could not find that medication log. It may have been removed.",
      404,
    );
  if (!(await canReadKid(auth.user, kidId, "student_health")))
    return jsonError(
      "This student's records are open to their family and their own teachers only.",
      403,
    );

  const ok = await markMedicationLog(
    parsed.data.id,
    parsed.data.status,
    auth.user.id,
  );
  if (!ok)
    return jsonError(
      "We could not find that medication log. It may have been removed.",
      404,
    );
  return jsonOk(null, "Medication log mark successfully");
});
