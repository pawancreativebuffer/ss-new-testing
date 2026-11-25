import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { CardDetailView, getGiftCard } from "@/features/giftcards";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const card = await getGiftCard(Number(id));
  return buildMetadata({
    title: card?.name ?? "Gift Card",
    path: `/card-detail/${id}`,
  });
}

/** Public gift-card detail (legacy `card_detail`). */
export default async function CardDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const card = await getGiftCard(Number(id));
  if (!card) notFound();

  return (
    <div className="space-y-6">
      <Link
        href={ROUTES.public.giftCards}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Back to gift cards
      </Link>
      <CardDetailView card={card} />
    </div>
  );
}
