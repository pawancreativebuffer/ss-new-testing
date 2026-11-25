/**
 * POST /api/incidents/teacher-sign — legacy `IncidentController@teacherSign`
 * (PHASE_5_PLAN §5b.3). Validates `incident_id` + `teacher_sign_file`
 * (file|mimes:png,jpg,jpeg|max:2048); saves it, sets sign_url + teacher_sign_file. No
 * notification.
 */
import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, fileOrKey, jsonError, jsonOk } from "@/server/http";
import type { Uploadable } from "@/server/storage";
import { storeTeacherSignature } from "@/features/incidents/services/incidents.service";

export const dynamic = "force-dynamic";

const MAX_BYTES = 2048 * 1024; // 2MB
const ALLOWED = new Set(["image/png", "image/jpeg", "image/jpg"]);

export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "incidents",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const form = await request.formData().catch(() => null);
  if (!form) return jsonError("Please check the details and try again.", 400);

  const incidentId = Number(form.get("incident_id"));
  if (!Number.isInteger(incidentId) || incidentId <= 0) {
    return jsonError("Please check the details and try again.", 422, {
      incident_id: ["The incident id field is required."],
    });
  }

  const uploaded = await fileOrKey(form, "teacher_sign_file");
  const fileError = validateSignature(uploaded);
  if (fileError) {
    return jsonError("Please check the details and try again.", 422, {
      teacher_sign_file: [fileError],
    });
  }

  const result = await storeTeacherSignature(
    incidentId,
    uploaded as Uploadable,
    auth.user,
  );
  if (result === "not-found")
    return jsonError(
      "We could not find that report. It may have been removed.",
      404,
    );
  if (result === "not-their-report") {
    /* The staff line is signed by whoever the report names, or by a teacher of
       the child it is about — the route itself only ever asked for a token. */
    return jsonError(
      "This report is open to the office and to the student's own teachers.",
      403,
    );
  }
  return jsonOk(null, "Signature saved successfully");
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
    return "The staff signature field is required.";
  }
  if (!(file instanceof File)) return null;
  if (file.size > MAX_BYTES) return "The signature must not exceed 2MB.";
  if (file.type && !ALLOWED.has(file.type)) {
    return "The signature must be a png, jpg or jpeg image.";
  }
  return null;
}
