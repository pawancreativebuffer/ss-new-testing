/**
 * GET /api/incidents/incident-detail/:id — legacy `Api\IncidentController@incidentDetail`
 * (PHASE_5_PLAN §5b.3). Returns the incident with students + teacher.
 *
 * Open to whoever the report reaches. Legacy answered the school portal only,
 * which left a parent reading a widened-out list row instead: they could add
 * their signature to their own child's report and then never see it, because
 * the screen had no way to ask what the report actually holds.
 */
import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import {
  canReadIncident,
  getIncident,
} from "@/features/incidents/services/incidents.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAnyApi(request, { module: "incidents" });
    if (auth.response) return auth.response;
    const user = auth.user;

    const { id } = await params;
    const incidentId = Number(id);
    if (!Number.isInteger(incidentId))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    const incident = await getIncident(incidentId);
    if (!incident)
      return jsonError(
        "We could not find that report. It may have been removed.",
        404,
      );
    if (!(await canReadIncident(incident, user))) {
      return jsonError(
        "This report is shared only once it is approved, and only with the student's family and teachers.",
        403,
      );
    }
    return jsonOk(incident, "OK");
  },
);
