"use client";

/**
 * Public gift-card listing (legacy `home` + `load-card-data`/`load-shoes-data`). Two variety
 * tabs — Pledge Gift Cards and Donate Shoe — over the server-loaded active cards. Each card
 * links to its detail page.
 */
import { useMemo, useState } from "react";
import Link from "next/link";

import { ROUTES } from "@/config/routes";
import { formatCurrency } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { GIFT_VARIETY, type GiftCardItem } from "../types";

function CardTile({ card }: { card: GiftCardItem }) {
  return (
    <Link href={ROUTES.public.cardDetail(card.id)}>
      <Card className="h-full transition-shadow hover:shadow-md">
        <CardHeader className="p-0">
          <div className="aspect-video w-full overflow-hidden bg-muted">
            {card.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={card.image_url}
                alt={card.name}
                loading="lazy"
                decoding="async"
                className="size-full object-cover"
              />
            ) : (
              <div className="flex size-full items-center justify-center text-sm text-muted-foreground">
                {card.name}
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-1 pt-4">
          <CardTitle className="line-clamp-2 text-base">{card.name}</CardTitle>
          {card.discount > 0 ? (
            <Badge variant="secondary">{card.discount}% off</Badge>
          ) : null}
        </CardContent>
        <CardFooter className="justify-between">
          <span className="font-semibold">{formatCurrency(card.price)}</span>
          <span className="text-sm text-primary">View &amp; pledge →</span>
        </CardFooter>
      </Card>
    </Link>
  );
}

export function GiftCardGrid({ cards }: { cards: GiftCardItem[] }) {
  const [tab, setTab] = useState<string>(GIFT_VARIETY.PLEDGE);
  const byVariety = useMemo(
    () => cards.filter((c) => c.variety === tab),
    [cards, tab],
  );

  return (
    <div className="space-y-6">
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value={GIFT_VARIETY.PLEDGE}>Gift Cards</TabsTrigger>
          <TabsTrigger value={GIFT_VARIETY.SHOE}>Donate Shoes</TabsTrigger>
        </TabsList>
      </Tabs>

      {byVariety.length === 0 ? (
        <p className="py-16 text-center text-muted-foreground">
          Nothing available here right now.
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {byVariety.map((card) => (
            <CardTile key={card.id} card={card} />
          ))}
        </div>
      )}
    </div>
  );
}
