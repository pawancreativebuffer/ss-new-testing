/**
 * GET /api/incidents/delete/:id — legacy `Api\IncidentController@delete` (PHASE_5_PLAN §5b.3).
 * Soft-deletes the incident and cascades to `incident_students`. Returns `{status:true,...}`.
 */
import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { deleteIncident } from "@/features/incidents/services/incidents.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeSchoolApi(request, {
      module: "incidents",
      needed: "write",
    });
    if (auth.response) return auth.response;

    const { id } = await params;
    const incidentId = Number(id);
    if (!Number.isInteger(incidentId))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    const result = await deleteIncident(incidentId, auth.user);
    if (result === "not-found")
      return jsonError(
        "We could not find that report. It may have been removed.",
        404,
      );
    if (result === "not-their-report") {
      /* A school role was the whole question here, so any teacher could remove
         any report in the school by id. The service holds them to the reports
         they are named on and the children of their own rooms — the same reach
         the app's own list has — and says so rather than answering 404. */
      return jsonError(
        "This report is open to the office and to the student's own teachers.",
        403,
      );
    }
    return jsonOk(null, "Incident deleted successfully");
  },
);
