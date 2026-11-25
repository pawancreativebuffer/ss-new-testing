import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Clock } from "lucide-react";

import { ROUTES } from "@/config/routes";
import { formatCurrency } from "@/lib/format";
import { buildMetadata } from "@/lib/metadata";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { finalizeFromSession } from "@/features/donations";

export const metadata: Metadata = buildMetadata({
  title: "Donation Confirmed",
  path: ROUTES.public.donationThankYou,
  noIndex: true,
});

/**
 * Donation confirmation (legacy `donate-success`). Finalizes the Stripe Checkout Session here
 * too (idempotent with the webhook), so the receipt shows even before the webhook fires.
 */
export default async function DonationThankYouPage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string }>;
}) {
  const { session_id } = await searchParams;
  const donation = session_id ? await finalizeFromSession(session_id) : null;

  if (!donation) {
    return (
      <div className="mx-auto max-w-lg space-y-6 text-center">
        <Clock className="mx-auto size-12 text-muted-foreground" />
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">
            We&apos;re confirming your gift
          </h1>
          <p className="text-muted-foreground">
            Your payment is being processed. If you completed checkout, a
            receipt will arrive shortly. You can safely close this page.
          </p>
        </div>
        <Button render={<Link href={ROUTES.public.donate} />}>
          Back to donations
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-6 text-center">
      <CheckCircle2 className="mx-auto size-12 text-emerald-600" />
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Thank you for your donation!</h1>
        <p className="text-muted-foreground">
          Your generosity makes a real difference for our students.
        </p>
      </div>

      <Card className="text-left">
        <CardHeader>
          <CardTitle>Donation receipt</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Amount</span>
            <span className="font-medium">
              {formatCurrency(donation.amount)}
            </span>
          </div>
          {donation.donate_type && donation.dedicatees_name ? (
            <div className="flex justify-between">
              <span className="text-muted-foreground">Dedication</span>
              <span>
                {donation.donate_type} {donation.dedicatees_name}
              </span>
            </div>
          ) : null}
          {donation.receipt_url ? (
            <div className="flex justify-between">
              <span className="text-muted-foreground">Receipt</span>
              <a
                href={donation.receipt_url}
                target="_blank"
                rel="noreferrer"
                className="text-primary hover:underline"
              >
                View on Stripe
              </a>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Button render={<Link href={ROUTES.home} />}>Back to home</Button>
    </div>
  );
}
