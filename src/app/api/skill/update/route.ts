import { z } from "zod";

import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { skillFormSchema } from "@/features/assessments/schemas";
import { updateSkill } from "@/features/assessments/services/skills.service";

export const dynamic = "force-dynamic";

const bodySchema = skillFormSchema.extend({
  id: z.coerce.number().int().positive(),
});

/** POST /api/skill/update — update a Skill/Type. */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "goal_setup",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const { id, ...data } = parsed.data;
  const ok = await updateSkill(id, data, auth.user.id);
  if (!ok)
    return jsonError(
      "We could not find that skill. It may have been removed.",
      404,
    );
  return jsonOk({ id }, "Skill updated successfully.");
});
