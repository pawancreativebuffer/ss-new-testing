import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk, validationError } from "@/server/http";
import { goalTemplateSchema } from "@/features/goals/schemas";
import { updateTemplate } from "@/features/goals/services/goals.service";

/**
 * POST /api/goals/templates/update/{id} — save a goal definition.
 *
 * Sending `items` means the shape of what teachers record has changed, and the
 * template gains a version; assignments already made stay on the version they
 * were made against, so nobody's history is rewritten.
 */
export const POST = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeSchoolApi(request, {
      module: "goal_setup",
      needed: "write",
    });
    if (auth.response) return auth.response;

    const { id } = await params;
    const templateId = Number(id);
    if (!Number.isInteger(templateId) || templateId <= 0) {
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        422,
      );
    }

    const parsed = goalTemplateSchema.safeParse(
      await request.json().catch(() => ({})),
    );
    if (!parsed.success) return validationError(parsed.error);

    const ok = await updateTemplate(templateId, parsed.data, auth.user);
    if (!ok)
      return jsonError(
        "We could not find that goal. It may have been removed.",
        404,
      );
    return jsonOk({ id: templateId }, "Goal saved successfully.");
  },
);
