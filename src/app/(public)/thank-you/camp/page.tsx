import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Clock } from "lucide-react";

import { ROUTES } from "@/config/routes";
import { formatCurrency } from "@/lib/format";
import { buildMetadata } from "@/lib/metadata";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { finalizeFromSession } from "@/features/camp";

export const metadata: Metadata = buildMetadata({
  title: "Registration Confirmed",
  path: ROUTES.public.campThankYou,
  noIndex: true,
});

/**
 * Camp registration confirmation (legacy success redirect). Finalizes the Checkout Session here
 * (idempotent with the webhook), so the confirmation shows even before the webhook fires.
 */
export default async function CampThankYouPage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string }>;
}) {
  const { session_id } = await searchParams;
  const registration = session_id
    ? await finalizeFromSession(session_id)
    : null;

  if (!registration) {
    return (
      <div className="mx-auto max-w-lg space-y-6 text-center">
        <Clock className="mx-auto size-12 text-muted-foreground" />
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">
            We&apos;re confirming your registration
          </h1>
          <p className="text-muted-foreground">
            Your payment is being processed. If you completed checkout, a
            confirmation email will arrive shortly.
          </p>
        </div>
        <Button render={<Link href={ROUTES.home} />}>Back to home</Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-6 text-center">
      <CheckCircle2 className="mx-auto size-12 text-emerald-600" />
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">You&apos;re registered!</h1>
        <p className="text-muted-foreground">
          Thank you for registering for Super School Summer Camp. A confirmation
          email and invoice are on their way.
        </p>
      </div>

      <Card className="text-left">
        <CardHeader>
          <CardTitle>Registration summary</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Student</span>
            <span>{registration.student_name}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Amount</span>
            <span className="font-medium">
              {formatCurrency(registration.amount ?? 0)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Status</span>
            <span>{registration.payment_status}</span>
          </div>
          {registration.sessions.length > 0 ? (
            <div className="border-t pt-2">
              <span className="text-muted-foreground">Sessions</span>
              <ul className="mt-1 list-inside list-disc">
                {registration.sessions.map((s) => (
                  <li key={s.id}>{s.label}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Button render={<Link href={ROUTES.home} />}>Back to home</Button>
    </div>
  );
}
