/**
 * GET /api/incidents/download/:id — incident report PDF (legacy
 * `IncidentController@downloadIncidentPdf` → `exportIncidentReport.pdf`).
 *
 * Accepts either a web session cookie (the portal "Download report" link) or a Bearer token
 * (mobile API), since the browser `<a download>` cannot send a Bearer header.
 */
import { SCHOOL_PORTAL_ROLES, type Role } from "@/config/constants";
import { getBearerUser, getCurrentUser } from "@/server/auth/session";
import { apiHandler, jsonError } from "@/server/http";
import {
  canReadIncident,
  exportIncidentReport,
  getIncident,
} from "@/features/incidents/services/incidents.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const user =
      (await getCurrentUser()) ??
      (await getBearerUser(request, { writtenRole: true }));
    if (!user || !SCHOOL_PORTAL_ROLES.includes(user.role as Role)) {
      return jsonError("Your session has expired. Please sign in again.", 401);
    }

    const { id } = await params;
    const incidentId = Number(id);
    if (!Number.isInteger(incidentId))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    /*
     * Whose report this is, which the role alone does not say.
     *
     * `incident-detail/[id]` asks `canReadIncident` before handing the record
     * over; this route handed the same record over as a PDF to any portal role
     * that knew an id. The rule is the one already written: the office reads
     * every report, a teacher one they are named on or one about a child in
     * their rooms.
     */
    const incident = await getIncident(incidentId);
    if (!incident)
      return jsonError(
        "We could not find that report. It may have been removed.",
        404,
      );
    if (!(await canReadIncident(incident, user)))
      return jsonError(
        "This report is shared only once it is approved, and only with the student's family and teachers.",
        403,
      );

    const pdf = await exportIncidentReport(incidentId);
    if (!pdf)
      return jsonError(
        "We could not find that report. It may have been removed.",
        404,
      );

    return new Response(pdf as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          'attachment; filename="exportIncidentReport.pdf"',
      },
    });
  },
);
