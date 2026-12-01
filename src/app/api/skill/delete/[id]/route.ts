import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { deleteSkill } from "@/features/assessments/services/skills.service";

export const dynamic = "force-dynamic";

/** DELETE /api/skill/delete/:id — delete a Skill/Type. */
export const DELETE = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeSchoolApi(request, {
      module: "goal_setup",
      needed: "admin",
    });
    if (auth.response) return auth.response;

    const { id } = await params;
    const ok = await deleteSkill(Number(id), auth.user.id);
    if (!ok)
      return jsonError(
        "We could not find that skill. It may have been removed.",
        404,
      );
    return jsonOk({ id: Number(id) }, "Skill deleted successfully.");
  },
);
