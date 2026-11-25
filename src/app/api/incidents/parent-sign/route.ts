import { ROLE } from "@/config/constants";
import { getBearerUser } from "@/server/auth/session";
import { apiHandler, fileOrKey, jsonError, jsonOk } from "@/server/http";
import type { Uploadable } from "@/server/storage";
import { storeParentSignature } from "@/features/incidents/services/incidents.service";

export const dynamic = "force-dynamic";

const MAX_BYTES = 2048 * 1024; // 2MB, as the legacy validator has it
const ALLOWED = new Set(["image/png", "image/jpeg", "image/jpg"]);

/**
 * POST /api/incidents/parent-sign — a parent signs their child's report.
 *
 * `multipart/form-data`: `incident_id` and `parent_sign_file`.
 *
 * The teacher's equivalent sits behind the school-portal guard; this one cannot,
 * because the person signing is a parent. What it guards instead is the thing
 * that actually matters — the incident has to be about a child of theirs. The
 * legacy app let parents sign through `incidents/update` with no such check.
 */
export const POST = apiHandler(async (request: Request) => {
  const user = await getBearerUser(request);
  if (!user)
    return jsonError("Your session has expired. Please sign in again.", 401);
  if (user.role !== ROLE.PARENT) {
    return jsonError("Only a parent can sign this report.", 403);
  }

  const form = await request.formData().catch(() => null);
  if (!form) return jsonError("Please check the details and try again.", 400);

  const incidentId = Number(form.get("incident_id"));
  if (!Number.isInteger(incidentId) || incidentId <= 0) {
    return jsonError("Please check the details and try again.", 422, {
      incident_id: ["The incident id field is required."],
    });
  }

  const uploaded = await fileOrKey(form, "parent_sign_file");
  const fileError = validateSignature(uploaded);
  if (fileError) {
    return jsonError("Please check the details and try again.", 422, {
      parent_sign_file: [fileError],
    });
  }

  const result = await storeParentSignature(
    incidentId,
    uploaded as Uploadable,
    user,
  );
  if (result === "not-found")
    return jsonError(
      "We could not find that report. It may have been removed.",
      404,
    );
  if (result === "not-their-child") {
    return jsonError("This report is about a different student.", 403);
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
    return "The parent signature field is required.";
  }
  if (!(file instanceof File)) return null;
  if (file.size > MAX_BYTES) return "The signature must not exceed 2MB.";
  if (file.type && !ALLOWED.has(file.type)) {
    return "The signature must be a png, jpg or jpeg image.";
  }
  return null;
}
