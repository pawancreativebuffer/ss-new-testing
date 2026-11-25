/**
 * POST /api/incidents/decline-request — legacy `IncidentController@declineRequest`
 * (PHASE_5_PLAN §5b.3). Validates `incident_id` + `rejection_reason` (required|max:255);
 * sets status=2 + reason.
 */
import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { incidentDeclineSchema } from "@/features/incidents/schemas";
import { declineIncident } from "@/features/incidents/services/incidents.service";

export const dynamic = "force-dynamic";

export const POST = apiHandler(async (request: Request) => {
  /*
   * The office's, and only theirs.
   *
   * A teacher may write a report and correct or withdraw their own; deciding
   * one is a different act, and it is signed. This guard let a teacher through
   * because it admits every portal role — the button was hidden from them in
   * both clients, which is not the same as being refused.
   */
  const auth = await authorizeAdminApi(request, { module: "incidents" });
  if (auth.response) return auth.response;

  const body = await readBody(request);
  const parsed = incidentDeclineSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const ok = await declineIncident(
    parsed.data.incident_id,
    parsed.data.rejection_reason,
    auth.user,
  );
  if (!ok)
    return jsonError(
      "We could not find that report. It may have been removed.",
      404,
    );
  return jsonOk(null, "Incident declined successfully");
});

async function readBody(request: Request): Promise<Record<string, unknown>> {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    return (await request.json().catch(() => ({}))) as Record<string, unknown>;
  }
  const form = await request.formData().catch(() => null);
  if (!form) return {};
  return {
    incident_id: form.get("incident_id"),
    rejection_reason: form.get("rejection_reason"),
  };
}
