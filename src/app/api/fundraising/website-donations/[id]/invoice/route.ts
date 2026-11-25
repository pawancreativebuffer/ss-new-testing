/**
 * GET /api/fundraising/website-donations/:id/invoice — donation invoice PDF (legacy
 * `FundraisingController@downloadinvoicePdf` → `downloadInvoice.pdf`).
 *
 * Accepts either a web session cookie (the portal "Download" link) or a Bearer token, since a
 * browser `<a download>` cannot send an Authorization header.
 */
import { SCHOOL_PORTAL_ROLES, type Role } from "@/config/constants";
import { getBearerUser, getCurrentUser } from "@/server/auth/session";
import { apiHandler, jsonError } from "@/server/http";
import { renderDonationInvoicePdf } from "@/server/pdf/donation-invoice";
import { getDonationInvoiceData } from "@/features/fundraising/services/fundraising.service";

export const dynamic = "force-dynamic";

export const GET = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const user = (await getCurrentUser()) ?? (await getBearerUser(request));
    if (!user || !SCHOOL_PORTAL_ROLES.includes(user.role as Role)) {
      return jsonError("Your session has expired. Please sign in again.", 401);
    }

    const { id } = await params;
    const donationId = Number(id);
    if (!Number.isInteger(donationId))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    const data = await getDonationInvoiceData(donationId);
    if (!data)
      return jsonError(
        "We could not find that donation. It may have been removed.",
        404,
      );

    const pdf = renderDonationInvoicePdf(data);
    return new Response(pdf as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="downloadInvoice.pdf"',
      },
    });
  },
);
