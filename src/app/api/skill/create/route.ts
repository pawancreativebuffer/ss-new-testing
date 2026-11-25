import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { skillFormSchema } from "@/features/assessments/schemas";
import { createSkill } from "@/features/assessments/services/skills.service";

export const dynamic = "force-dynamic";

/** POST /api/skill/create — create a Skill/Type. */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "goal_setup",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const parsed = skillFormSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) return jsonError("Type name is required.", 422);

  const id = await createSkill(parsed.data, auth.user.id);
  return jsonOk({ id }, "Skill added successfully.", 201);
});
