import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { canReadKid } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import {
  deleteSeizure,
  getSeizure,
} from "@/features/medical/services/seizures.service";

export const dynamic = "force-dynamic";

/**
 * Delete a seizure log (soft-delete). Legacy used `GET /track-seizure/delete/{id}`; we
 * implement it as DELETE and also accept GET for mobile-app parity.
 */
async function handle(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await authorizeSchoolApi(request, {
    module: "seizures",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const { id } = await params;
  const seizureId = Number(id);
  if (!Number.isInteger(seizureId))
    return jsonError(
      "We could not open that. Please go back to the list and try again.",
      400,
    );

  /*
   * Only a log about a child this person is responsible for.
   *
   * A soft delete still takes the record off every screen the family and the
   * office read, and this asked for an id and a portal token — so any teacher
   * could clear any child's seizure history.
   */
  const existing = await getSeizure(seizureId);
  if (!existing || existing.kid_id == null)
    return jsonError(
      "We could not find that seizure log. It may have been removed.",
      404,
    );
  if (!(await canReadKid(auth.user, existing.kid_id, "seizures")))
    return jsonError(
      "This student's records are open to their family and their own teachers only.",
      403,
    );

  const ok = await deleteSeizure(seizureId, auth.user.id);
  if (!ok)
    return jsonError(
      "We could not find that seizure log. It may have been removed.",
      404,
    );
  return jsonOk(null, "Track Seizure deleted successfully.");
}

export const DELETE = apiHandler(handle);
export const GET = apiHandler(handle);
