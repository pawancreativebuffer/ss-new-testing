import { ROLE, type Role } from "@/config/constants";
import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { incidentApiListQuerySchema } from "@/features/incidents/schemas";
import { listIncidentsApi } from "@/features/incidents/services/incidents.service";

export const dynamic = "force-dynamic";

/** Roles allowed to read incidents over the API (adds PARENT to the school portal set). */
const LIST_ROLES: readonly Role[] = [
  ROLE.TEACHER,
  ROLE.SCHOOL_ADMIN,
  ROLE.PARENT,
  /* Passed only with Read on Incidents, by `authorizeAnyApi`. */
  ROLE.CUSTOM,
];

/**
 * POST /api/incidents/list — role-scoped incidents list (legacy `Api\IncidentController`
 * list). Filters/pagination arrive in the JSON body (start_date/end_date/student_id +
 * page/pageSize/search/sort). The create endpoint stays at `POST /api/incidents`.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, { module: "incidents" });
  if (auth.response) return auth.response;
  const user = auth.user;
  if (!LIST_ROLES.includes(user.role as Role)) {
    return jsonError(
      "Incident reports are open to school staff and the office only.",
      403,
    );
  }

  const parsed = incidentApiListQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const data = await listIncidentsApi(parsed.data, user);
  return jsonOk(data, "OK");
});
