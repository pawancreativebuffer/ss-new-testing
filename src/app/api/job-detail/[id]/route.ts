import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { getVacancy } from "@/features/vacancies/services/vacancies.service";

export const dynamic = "force-dynamic";

/** GET /api/job-detail/:id — public single-job detail (legacy `VacancyController@show`). */
export const GET = apiHandler(
  async (
    _request: Request,
    { params }: { params: Promise<{ id: string }> },
  ) => {
    const { id } = await params;
    const job = await getVacancy(Number(id));
    if (!job)
      return jsonError(
        "We could not find that job. It may have been removed.",
        404,
      );
    return jsonOk(job, "Job details.");
  },
);
