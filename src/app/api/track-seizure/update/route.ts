import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { canReadKid } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { seizureSchema } from "@/features/medical/schemas";
import {
  getSeizure,
  updateSeizure,
} from "@/features/medical/services/seizures.service";

/** POST /api/track-seizure/update — update a seizure log (mirrors legacy API `update`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "seizures",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const body = (await request.json().catch(() => null)) as
    | (Record<string, unknown> & { id?: unknown })
    | null;
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) {
    return jsonError("Please check the details and try again.", 422, {
      id: ["The id field is required."],
    });
  }

  const parsed = seizureSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  /*
   * The child it is about now, and the child it would be about after.
   *
   * Both, because an edit that took only the new `kid_id` on trust was a way to
   * rewrite another family's record — and moving a log onto one's own child a
   * way to read it back. Nothing but a token stood in front of either.
   */
  const existing = await getSeizure(id);
  if (!existing || existing.kid_id == null)
    return jsonError(
      "We could not find that seizure log. It may have been removed.",
      404,
    );
  const reachable =
    (await canReadKid(auth.user, existing.kid_id, "seizures")) &&
    (existing.kid_id === parsed.data.kid_id ||
      (await canReadKid(auth.user, parsed.data.kid_id, "seizures")));
  if (!reachable)
    return jsonError(
      "This student's records are open to their family and their own teachers only.",
      403,
    );

  const userId = parsed.data.user_id ?? auth.user.id;
  const ok = await updateSeizure(
    id,
    { ...parsed.data, user_id: userId },
    auth.user.id,
  );
  if (!ok)
    return jsonError(
      "We could not find that seizure log. It may have been removed.",
      404,
    );
  return jsonOk(null, "Track Seizure has been updated successfully.");
});
