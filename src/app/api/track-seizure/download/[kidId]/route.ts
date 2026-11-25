/**
 * GET /api/track-seizure/download/:kidId — seizure medical-log PDF (legacy
 * `TrackSeizureController@downloadTrackSeizure`, web route
 * `school-admin/download-track-seizure/{student_id}`).
 *
 * Accepts a web session cookie (portal "Download PDF" link) or a Bearer token (mobile API).
 */
import { canReadKid } from "@/server/auth/kid-access";
import { getBearerUser, getCurrentUser } from "@/server/auth/session";
import { apiHandler, jsonError } from "@/server/http";
import { downloadSeizurePdf } from "@/features/medical/services/seizures.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler(
  async (
    request: Request,
    { params }: { params: Promise<{ kidId: string }> },
  ) => {
    const user =
      (await getCurrentUser()) ??
      (await getBearerUser(request, { writtenRole: true }));
    if (!user)
      return jsonError("Your session has expired. Please sign in again.", 401);

    const { kidId } = await params;
    const id = Number(kidId);
    if (!Number.isInteger(id))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    /*
     * The report is the log, so it reaches exactly as far.
     *
     * A family may read their own child's seizure history on the phone; the
     * printable version of the same page cannot be the one door that refuses
     * them — nor may it open another family's.
     */
    if (!(await canReadKid(user, id, "seizures")))
      return jsonError(
        "This student's records are open to their family and their own teachers only.",
        403,
      );

    const pdf = await downloadSeizurePdf(id);
    if (!pdf)
      return jsonError(
        "We could not find that student. It may have been removed.",
        404,
      );

    return new Response(pdf as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          'attachment; filename="downloadTrackSeizure.pdf"',
      },
    });
  },
);
