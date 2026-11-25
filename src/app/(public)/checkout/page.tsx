import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { CheckoutForm } from "@/features/giftcards";

export const metadata: Metadata = buildMetadata({
  title: "Checkout",
  path: ROUTES.public.checkout,
  noIndex: true,
});

/** Gift-card checkout (legacy `checkout` + `pledgeCard`). The cart lives client-side. */
export default function CheckoutPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <h1 className="text-2xl font-semibold">Checkout</h1>
      <CheckoutForm />
    </div>
  );
}
