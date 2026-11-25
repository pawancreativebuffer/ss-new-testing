import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { GiftCardGrid, listGiftCards } from "@/features/giftcards";

export const metadata: Metadata = buildMetadata({
  title: "Gift Cards & Shoe Donations",
  path: ROUTES.public.giftCards,
});

/** Public gift-card storefront (legacy `home` listing). */
export default async function GiftCardsPage() {
  const cards = await listGiftCards({});

  return (
    <div className="space-y-8">
      <div className="space-y-2 text-center">
        <h1 className="text-3xl font-semibold">Support our students</h1>
        <p className="text-muted-foreground">
          Pledge a gift card or donate shoes to help our students thrive.
        </p>
      </div>
      <GiftCardGrid cards={cards} />
    </div>
  );
}
