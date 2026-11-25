import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { teacherListQuerySchema } from "@/features/teachers/schemas";
import { listTeachers } from "@/features/teachers/services/teachers.service";

export const dynamic = "force-dynamic";

/** POST /api/staff — paginated staff list (mirrors legacy `getStaffList`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAdminApi(request, {
    module: "staff",
    needed: "read",
  });
  if (auth.response) return auth.response;

  const parsed = teacherListQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const result = await listTeachers(parsed.data);
  return jsonOk(result, "OK");
});
