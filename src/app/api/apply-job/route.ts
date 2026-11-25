import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { applyJobSchema } from "@/features/vacancies/schemas";
import { applyJob } from "@/features/vacancies/services/vacancies.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/apply-job — public job application (legacy `Api\VacancyController@applyJob`).
 * JSON body; the résumé is a pre-uploaded filename (from `/api/uploadResume`).
 */
export const POST = apiHandler(async (request: Request) => {
  const body = await request.json().catch(() => null);
  const parsed = applyJobSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors,
    );
  }
  const id = await applyJob(parsed.data, null);
  return jsonOk({ id }, "Candidate created successfully");
});
