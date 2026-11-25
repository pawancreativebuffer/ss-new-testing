import { apiHandler, jsonOk } from "@/server/http";
import { listAllJobs } from "@/features/vacancies/services/vacancies.service";

export const dynamic = "force-dynamic";

/** GET /api/all-job-list — public list of open positions (legacy `allJobList`). */
export const GET = apiHandler(async () => {
  const jobs = await listAllJobs();
  return jsonOk(jobs, "OK");
});
