import { authorizeAdminApi } from "@/server/auth/api-guard";
import { canReadKid } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { approveAllMediaForKid } from "@/features/media/services/media.service";

export const dynamic = "force-dynamic";

/** POST /api/media/approve-all/:kidId — approve every pending post of one student. */
export const POST = apiHandler(
  async (
    request: Request,
    { params }: { params: Promise<{ kidId: string }> },
  ) => {
    const auth = await authorizeAdminApi(request, { module: "media" });
    if (auth.response) return auth.response;

    const { kidId } = await params;
    const id = Number(kidId);
    if (!Number.isInteger(id) || id <= 0)
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        422,
      );

    /* A written role approves for the children within its reach only. */
    if (!(await canReadKid(auth.user, id, "media")))
      return jsonError("This student isn't in your reach.", 403);

    await approveAllMediaForKid(id, auth.user);
    return jsonOk({ kid_id: id }, "All media approved");
  },
);
