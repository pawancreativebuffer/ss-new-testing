import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk } from "@/server/http";
import { listAllShifts } from "@/features/shifts/services/shifts.service";

export const dynamic = "force-dynamic";

/** POST /api/shifts/list/all — id + name of every shift (mirrors legacy `listAll`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: "shifts" });
  if (auth.response) return auth.response;

  const body = (await request.json().catch(() => ({}))) as { search?: unknown };
  const search = typeof body.search === "string" ? body.search : undefined;
  const result = await listAllShifts(search);
  return jsonOk(result, "OK");
});
