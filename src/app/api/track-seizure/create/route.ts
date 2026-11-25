import { ROLE } from "@/config/constants";
import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { canReadKid } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { seizureSchema } from "@/features/medical/schemas";
import { createSeizure } from "@/features/medical/services/seizures.service";

/** POST /api/track-seizure/create — create a seizure log (mirrors legacy API `store`). */
const isOffice = (role: number | null): boolean => role === ROLE.SCHOOL_ADMIN;

export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "seizures",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = seizureSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }
  /*
   * Only about a child this person is responsible for.
   *
   * `kid_id` came straight off the request, so a teacher could write a seizure
   * into any child's record in the school — and because the write pushes
   * "<child> had a seizure" to that child's parents, it was also a way to
   * frighten a family the writer has nothing to do with.
   */
  if (!(await canReadKid(auth.user, parsed.data.kid_id, "seizures")))
    return jsonError(
      "This student's records are open to their family and their own teachers only.",
      403,
    );

  /*
   * Logged by whoever is logged in.
   *
   * The legacy validator takes `user_id` in the body, and it was written down
   * as sent — so a request made by hand could credit a child's seizure log to
   * another member of staff. Nothing offers that: the web fills in the current
   * user and the app sends no id at all. The office keeps the ability to file
   * one on somebody's behalf, which is the only place it is ever meant.
   */
  const userId = isOffice(auth.user.role)
    ? (parsed.data.user_id ?? auth.user.id)
    : auth.user.id;
  const id = await createSeizure(
    { ...parsed.data, user_id: userId },
    auth.user.id,
  );
  return jsonOk({ id }, "Track Seizure has been added successfully.", 201);
});
