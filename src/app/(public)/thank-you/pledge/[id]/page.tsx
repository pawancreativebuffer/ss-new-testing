import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2 } from "lucide-react";

import { ROUTES } from "@/config/routes";
import { formatCurrency } from "@/lib/format";
import { buildMetadata } from "@/lib/metadata";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getOrder } from "@/features/giftcards";

export const metadata: Metadata = buildMetadata({
  title: "Pledge Confirmed",
  path: "/thank-you/pledge",
  noIndex: true,
});

/** Pledge confirmation (legacy `pledge_thank_you`). */
export default async function PledgeThankYouPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const order = await getOrder(Number(id));
  if (!order) notFound();

  return (
    <div className="mx-auto max-w-lg space-y-6 text-center">
      <CheckCircle2 className="mx-auto size-12 text-emerald-600" />
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Thank you, {order.name}!</h1>
        <p className="text-muted-foreground">
          Your pledge has been received. Our team will be in touch.
        </p>
      </div>

      <Card className="text-left">
        <CardHeader>
          <CardTitle>Pledge {order.pledge_id}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Card</span>
            <span>{order.card_name}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">For</span>
            <span>{order.child_name}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Amount</span>
            <span className="font-medium">{formatCurrency(order.price)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Status</span>
            <span>
              {order.card_status} · {order.pledge_type}
            </span>
          </div>
        </CardContent>
      </Card>

      <Button render={<Link href={ROUTES.public.giftCards} />}>
        Back to gift cards
      </Button>
    </div>
  );
}
