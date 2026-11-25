/**
 * POST /api/incidents/approve-request — legacy `IncidentController@approveRequest`
 * (PHASE_5_PLAN §5b.3). Validates `incident_id` + `approval_signature`
 * (file|mimes:png,jpg,jpeg|max:2048); saves it, sets sign_url + admin_sign_file + status=1.
 */
import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, fileOrKey, jsonError, jsonOk } from "@/server/http";
import type { Uploadable } from "@/server/storage";
import { approveIncident } from "@/features/incidents/services/incidents.service";

export const dynamic = "force-dynamic";

const MAX_BYTES = 2048 * 1024; // 2MB
const ALLOWED = new Set(["image/png", "image/jpeg", "image/jpg"]);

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

  const form = await request.formData().catch(() => null);
  if (!form) return jsonError("Please check the details and try again.", 400);

  const incidentId = Number(form.get("incident_id"));
  if (!Number.isInteger(incidentId) || incidentId <= 0) {
    return jsonError("Please check the details and try again.", 422, {
      incident_id: ["The incident id field is required."],
    });
  }

  const uploaded = await fileOrKey(form, "approval_signature");
  const fileError = validateSignature(uploaded);
  if (fileError) {
    return jsonError("Please check the details and try again.", 422, {
      approval_signature: [fileError],
    });
  }

  const ok = await approveIncident(
    incidentId,
    uploaded as Uploadable,
    auth.user,
  );
  if (!ok)
    return jsonError(
      "We could not find that report. It may have been removed.",
      404,
    );
  return jsonOk(null, "Incident Reported");
});

/**
 * The signature is checked whether it arrived as bytes or as a key.
 *
 * A file uploaded straight to S3 has already been checked for type and size by
 * the endpoint that handed out the URL, so there is nothing left to measure
 * here — only that something came at all.
 */
function validateSignature(file: Uploadable | null): string | null {
  if (!file) {
    return "The approval signature field is required.";
  }
  if (!(file instanceof File)) return null;
  if (file.size > MAX_BYTES) return "The signature must not exceed 2MB.";
  if (file.type && !ALLOWED.has(file.type)) {
    return "The signature must be a png, jpg or jpeg image.";
  }
  return null;
}
