import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { payFor } from "@/features/teachers/services/pay-access";
import { getTeacher } from "@/features/teachers/services/teachers.service";

export const dynamic = "force-dynamic";

/** GET /api/staff/show/:id — full staff detail (mirrors legacy `show`). */
export const GET = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAdminApi(request, {
      module: "staff",
      needed: "read",
    });
    if (auth.response) return auth.response;

    const { id } = await params;
    const teacherId = Number(id);
    if (!Number.isInteger(teacherId))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    const teacher = await getTeacher(teacherId);
    if (!teacher)
      return jsonError(
        "We could not find that staff member. It may have been removed.",
        404,
      );
    return jsonOk(await payFor(auth.user, teacher), "OK");
  },
);
