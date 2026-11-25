import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { canReadKid } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { getSeizure } from "@/features/medical/services/seizures.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/track-seizure/show/:id — single seizure log. (Legacy `show` had a bug where it
 * returned an undefined variable; here we return the record properly.)
 */
export const GET = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeSchoolApi(request, { module: "seizures" });
    if (auth.response) return auth.response;

    const { id } = await params;
    const seizureId = Number(id);
    if (!Number.isInteger(seizureId))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    const seizure = await getSeizure(seizureId);
    /* A log with no child on it is no child's record. */
    if (!seizure || seizure.kid_id == null)
      return jsonError(
        "We could not find that seizure log. It may have been removed.",
        404,
      );

    /*
     * The child decides who reads it.
     *
     * Seizure ids are consecutive, so asking for the id next along walked the
     * whole school's medical history — this endpoint asked only for a
     * school-portal token. The rule is the one the download already applies:
     * the office, the staff of the child's room, their family.
     */
    if (!(await canReadKid(auth.user, seizure.kid_id, "seizures")))
      return jsonError(
        "This student's records are open to their family and their own teachers only.",
        403,
      );

    return jsonOk(seizure, "OK");
  },
);
