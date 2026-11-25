import { apiHandler, fileOrKey, jsonError, jsonOk } from "@/server/http";
import { saveUpload } from "@/server/storage";

export const dynamic = "force-dynamic";

/**
 * POST /api/uploadResume — public résumé upload (legacy `VacancyController@uploadResume`).
 * Multipart with a `resume` file part; returns the stored relative path (used as the `resume`
 * value in the subsequent `/api/apply-job` call).
 */
export const POST = apiHandler(async (request: Request) => {
  const form = await request.formData().catch(() => null);
  const file = form ? await fileOrKey(form, "resume") : null;
  if (!file) {
    return jsonError("Choose a file the app can read.", 422);
  }
  const saved = await saveUpload(file, "resumes");
  return jsonOk(saved.path, "Résumé uploaded successfully.");
});
